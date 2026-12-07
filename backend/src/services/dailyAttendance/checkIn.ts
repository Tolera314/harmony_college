/**
 * Student QR + GPS check-in. Trusts nothing from the phone: every check runs
 * on the server, in order; the first failure is written to the audit log
 * (attendance_check_ins) and returned as { error, reason }.
 */
import {
  AttendanceCheckInResult, AttendanceMethod, AttendanceQrStatus, AttendanceStatus, Prisma,
} from '@prisma/client';
import { prisma } from '../../lib/prisma';
import {
  eligibleStatuses, orgName, MAX_FUTURE_SKEW_MS, MAX_TRAVEL_SPEED_MPS, TRAVEL_SLACK_M, TRAVEL_WINDOW_MS,
} from './config';
import { extractToken, hashToken } from './qrToken';
import { AttendanceError, AttendanceSettingsView, formatDistance, getSettings, haversineM } from './settings';
import { clock, dateOnly, isoWeekday, localDate, localDayRange, localTime } from './time';
import { recalcStudentAttendance, serializeRecord } from './matrix';
import { closedDaysFor } from './closedDays';

export interface CheckInInput {
  qr?: unknown; latitude?: unknown; longitude?: unknown; accuracy?: unknown; locationTimestamp?: unknown;
}
export interface RequestMeta { ip?: string | null; userAgent?: string | null }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const GPS_TIP = 'Turn on GPS / precise location, step near a window and try again.';

/** Open now? (check-in day + within opening hours, organisation time zone) */
export function isWithinHours(s: AttendanceSettingsView, now: Date): boolean {
  const weekday = isoWeekday(localDate(now, s.timezone));
  const t = localTime(now, s.timezone).slice(0, 5);
  return s.checkInDays.includes(weekday) && t >= s.checkInOpens && t < s.checkInCloses;
}

export async function checkIn(userId: string, input: CheckInInput, meta: RequestMeta) {
  const now = clock.now();
  const log: {
    studentId?: string; qrCodeId?: string;
    latitude?: number; longitude?: number; accuracyM?: number; distanceM?: number; locationAt?: Date;
  } = {};

  // Keep whatever plausible location values we got, for the audit log.
  if (finite(input.latitude) && Math.abs(input.latitude) <= 90)    log.latitude  = input.latitude;
  if (finite(input.longitude) && Math.abs(input.longitude) <= 180) log.longitude = input.longitude;
  if (finite(input.accuracy) && input.accuracy >= 0 && input.accuracy < 1e7) log.accuracyM = input.accuracy;
  if (finite(input.locationTimestamp) && Math.abs(input.locationTimestamp - now.getTime()) < 365 * 864e5) {
    log.locationAt = new Date(input.locationTimestamp);
  }

  const writeLog = (result: AttendanceCheckInResult, reason: string | null, message: string | null, recordId?: string) =>
    prisma.attendanceCheckIn.create({
      data: {
        userId, result, reason, message,
        studentId:          log.studentId ?? null,
        qrCodeId:           log.qrCodeId ?? null,
        attendanceRecordId: recordId ?? null,
        latitude:   log.latitude  !== undefined ? new Prisma.Decimal(log.latitude.toFixed(7))  : null,
        longitude:  log.longitude !== undefined ? new Prisma.Decimal(log.longitude.toFixed(7)) : null,
        accuracyM:  log.accuracyM ?? null,
        distanceM:  log.distanceM ?? null,
        locationAt: log.locationAt ?? null,
        ip:         meta.ip?.slice(0, 100) ?? null,
        userAgent:  meta.userAgent?.slice(0, 500) ?? null,
        createdAt:  now,
      },
    });

  const reject = async (status: number, reason: string, message: string): Promise<never> => {
    await writeLog(AttendanceCheckInResult.REJECTED, reason, message);
    throw new AttendanceError(status, reason, message);
  };

  // 1. Linked student record
  const student = await prisma.studentRecord.findUnique({
    where: { userId }, select: { id: true, status: true, department: { select: { id: true, parentId: true } } },
  });
  if (!student) {
    return reject(403, 'not_linked', 'Your account is not linked to a student record yet. Please contact the Registrar.');
  }
  log.studentId = student.id;

  // 2. Eligible status
  if (!eligibleStatuses().includes(student.status)) {
    return reject(403, 'not_eligible', `Your student status (${student.status.toLowerCase().replace('_', ' ')}) does not allow check-in. Please contact the Registrar.`);
  }

  // 3. The QR code
  const token = extractToken(input.qr);
  const code = token
    ? await prisma.attendanceQrCode.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, status: true } })
    : null;
  if (!code) return reject(422, 'qr_invalid', `This is not a ${orgName()} attendance QR code. Scan the code displayed on campus.`);
  log.qrCodeId = code.id;
  if (code.status === AttendanceQrStatus.REPLACED) {
    return reject(422, 'qr_replaced', 'This QR code has been replaced by a new one. Scan the code currently displayed on campus.');
  }
  if (code.status !== AttendanceQrStatus.ACTIVE) {
    return reject(422, 'qr_inactive', 'Check-in with this QR code is switched off. Ask staff when it will be available again.');
  }

  // 4. Location configured + opening hours
  const s = await getSettings();
  if (s.latitude === null || s.longitude === null) {
    return reject(409, 'not_configured', 'Check-in has not been set up yet: the campus location is missing. Please tell an administrator.');
  }
  const todayKey = localDate(now, s.timezone);
  const closedToday = await closedDaysFor(student.department, todayKey, todayKey);
  if (closedToday.has(todayKey)) {
    const why = closedToday.get(todayKey);
    return reject(422, 'class_closed', `There is no class today${why ? ` (${why})` : ''}, so check-in is closed. You will not be marked absent.`);
  }
  if (!isWithinHours(s, now)) {
    return reject(422, 'outside_hours', `Check-in is closed right now. It is open ${s.hours} (${s.timezone}).`);
  }

  // 5. The location reading
  const { latitude: lat, longitude: lng, accuracy: acc, locationTimestamp: ts } = input;
  if (!finite(lat) || !finite(lng) || !finite(acc) || !finite(ts)) {
    return reject(422, 'location_missing', `We could not read your location. Allow location access for this site. ${GPS_TIP}`);
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0) || acc <= 0) {
    return reject(422, 'location_suspicious', `Your phone reported an impossible location. ${GPS_TIP}`);
  }
  if (acc > s.maxAccuracyM) {
    return reject(422, 'location_inaccurate', `Your location is only accurate to about ${Math.round(acc)} m (needs ${s.maxAccuracyM} m or better). ${GPS_TIP}`);
  }
  if (ts - now.getTime() > MAX_FUTURE_SKEW_MS) {
    return reject(422, 'location_suspicious', 'Your phone clock looks wrong. Set the date and time to automatic and try again.');
  }
  if (now.getTime() - ts > s.maxLocationAgeS * 1000) {
    return reject(422, 'location_stale', 'Your location reading is too old. Keep this page open a moment so we get a fresh GPS fix, then try again.');
  }

  // Impossible travel vs. this user's previous reading in the last 30 minutes.
  const prev = await prisma.attendanceCheckIn.findFirst({
    where: {
      userId, createdAt: { gte: new Date(now.getTime() - TRAVEL_WINDOW_MS) },
      latitude: { not: null }, longitude: { not: null }, locationAt: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    select: { latitude: true, longitude: true, accuracyM: true, locationAt: true },
  });
  if (prev) {
    const moved = haversineM(Number(prev.latitude), Number(prev.longitude), lat, lng);
    const elapsedS = Math.max(1, (ts - prev.locationAt!.getTime()) / 1000);
    const speed = Math.max(0, moved - ((prev.accuracyM ?? 0) + TRAVEL_SLACK_M)) / elapsedS;
    if (speed > MAX_TRAVEL_SPEED_MPS) {
      return reject(422, 'location_suspicious', 'Your location jumped too far, too fast to be real. Turn off any location-changing apps, then try again.');
    }
  }

  const distance = haversineM(s.latitude, s.longitude, lat, lng);
  log.distanceM = Math.round(distance * 10) / 10;
  if (distance > s.radiusM) {
    return reject(422, 'out_of_range', `You are about ${formatDistance(distance)} from ${orgName()}. Check-in only works within ${s.radiusM} m.`);
  }

  // 6. One check-in per day — row lock + unique key, so racing requests make one record.
  const today = localDate(now, s.timezone);
  const late = !!s.lateAfter && localTime(now, s.timezone) > `${s.lateAfter}:00`;
  const duplicate = () => reject(409, 'already_checked_in', 'You have already checked in today.');

  let record;
  try {
    record = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "StudentRecord" WHERE id = ${student.id} FOR UPDATE`;
      const existing = await tx.dailyAttendance.findUnique({
        where: { studentId_date_sessionId: { studentId: student.id, date: dateOnly(today), sessionId: '' } },
        select: { id: true },
      });
      if (existing) return null;
      return tx.dailyAttendance.create({
        data: {
          studentId: student.id, date: dateOnly(today), sessionId: '',
          status: late ? AttendanceStatus.LATE : AttendanceStatus.PRESENT,
          method: AttendanceMethod.QR, checkedInAt: now,
        },
        select: {
          id: true, date: true, status: true, method: true, checkedInAt: true, updatedAt: true,
          markedBy: { select: { fullName: true } },
        },
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return duplicate();
    throw e;
  }
  if (!record) return duplicate();

  await writeLog(AttendanceCheckInResult.ACCEPTED, null, null, record.id);
  await recalcStudentAttendance(student.id);

  return { record: { id: record.id, date: today, ...serializeRecord(record) }, distanceM: log.distanceM };
}

/** GET /student/attendance/today */
export async function getToday(userId: string) {
  const s = await getSettings();
  const now = clock.now();
  const today = localDate(now, s.timezone);
  const [student, active] = await Promise.all([
    prisma.studentRecord.findUnique({ where: { userId }, select: { id: true, department: { select: { id: true, parentId: true } } } }),
    prisma.attendanceQrCode.count({ where: { activeSlot: 1 } }),
  ]);
  const closed = student ? await closedDaysFor(student.department, today, today) : new Map<string, string | null>();
  const rec = student
    ? await prisma.dailyAttendance.findUnique({
        where:  { studentId_date_sessionId: { studentId: student.id, date: dateOnly(today), sessionId: '' } },
        select: { date: true, status: true, method: true, checkedInAt: true, updatedAt: true, markedBy: { select: { fullName: true } } },
      })
    : null;

  const closedReason: 'not_configured' | 'no_qr' | 'class_closed' | 'outside_hours' | null =
    !s.configured ? 'not_configured'
    : active === 0 ? 'no_qr'
    : closed.has(today) ? 'class_closed'
    : !isWithinHours(s, now) ? 'outside_hours'
    : null;

  return {
    date: today,
    linked: !!student,
    record: rec ? serializeRecord(rec) : null,
    open: closedReason === null,
    closedReason,
    closedNote: closed.get(today) ?? null,
    hours: s.hours,
    timezone: s.timezone,
    orgName: orgName(),
    maxAccuracyM: s.maxAccuracyM,
    maxLocationAgeS: s.maxLocationAgeS,
  };
}

/** GET /attendance-check-ins — audit log, newest first, max 300. Never contains tokens. */
export async function listCheckIns(q: { date?: unknown; result?: unknown; studentId?: unknown }) {
  const s = await getSettings();
  const where: Prisma.AttendanceCheckInWhereInput = {};
  if (typeof q.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.date)) {
    where.createdAt = localDayRange(q.date, s.timezone);
  }
  if (q.result === 'accepted') where.result = AttendanceCheckInResult.ACCEPTED;
  if (q.result === 'rejected') where.result = AttendanceCheckInResult.REJECTED;
  if (typeof q.studentId === 'string' && q.studentId) where.studentId = q.studentId;

  const rows = await prisma.attendanceCheckIn.findMany({
    where, orderBy: { createdAt: 'desc' }, take: 300,
    select: {
      id: true, createdAt: true, result: true, reason: true, message: true,
      latitude: true, longitude: true, accuracyM: true, distanceM: true, locationAt: true, qrCodeId: true, ip: true,
      user:    { select: { fullName: true } },
      student: { select: { id: true, studentId: true, user: { select: { fullName: true } } } },
    },
  });
  return rows.map(r => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    result: r.result.toLowerCase(),
    reason: r.reason,
    message: r.message,
    studentId: r.student?.id ?? null,
    studentNumber: r.student?.studentId ?? null,
    name: r.student?.user.fullName ?? r.user.fullName,
    latitude: r.latitude === null ? null : Number(r.latitude),
    longitude: r.longitude === null ? null : Number(r.longitude),
    accuracyM: r.accuracyM,
    distanceM: r.distanceM,
    locationAt: r.locationAt?.toISOString() ?? null,
    qrCodeId: r.qrCodeId,
    ip: r.ip,
  }));
}
