/**
 * Activity matrix (year heatmap), manual marking, and the students.attendance
 * percentage.
 *
 * Rules (shared by the server totals and the UI):
 *  • A day with a record shows that record.
 *  • A past class day with no record counts as absent — only on/after both
 *    trackingFrom (the first record of anyone) and the student's registration.
 *  • Today with no record stays open; future days and non-class weekdays are
 *    blank and not counted.
 *  • A closed day (holiday / no class, set by the HOD or an admin) with no
 *    record is blank and not counted either.
 *  • rate = round((present + late) × 100 / classDays), null with no class days.
 */
import { AttendanceMethod, AttendanceStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AttendanceError, getSettings } from './settings';
import { addDays, clock, dateKey, dateOnly, isDateString, isoWeekday, localDate } from './time';
import { applicableClosures, closedDaysFor, closuresBetween } from './closedDays';

// ── Scope ─────────────────────────────────────────────────────────────────────

export type Scope =
  | { kind: 'all' }
  | { kind: 'instructor'; instructorRecordId: string | null }
  | { kind: 'self'; studentId: string | null }
  /** Head of department: their department + sub-departments, view only */
  | { kind: 'department'; departmentIds: string[] };

export interface ScopeUser { userId: string; role: Role; roles: Role[] }

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.SUPER_ADMIN];

/** Active role decides first; other assigned roles are the fallback. */
export async function resolveScope(user: ScopeUser): Promise<Scope> {
  const ordered = [user.role, ...user.roles.filter(r => r !== user.role)];
  for (const role of ordered) {
    if (ADMIN_ROLES.includes(role)) return { kind: 'all' };
    if (role === Role.INSTRUCTOR) {
      const rec = await prisma.instructorRecord.findUnique({ where: { userId: user.userId }, select: { id: true, isActive: true } });
      return { kind: 'instructor', instructorRecordId: rec?.isActive ? rec.id : null };
    }
    if (role === Role.DEPARTMENT_HEAD) {
      const hod = await prisma.departmentHeadRecord.findFirst({ where: { userId: user.userId, isActive: true }, select: { departmentId: true } });
      if (hod) {
        const children = await prisma.department.findMany({ where: { parentId: hod.departmentId }, select: { id: true } });
        return { kind: 'department', departmentIds: [hod.departmentId, ...children.map(c => c.id)] };
      }
    }
    if (role === Role.STUDENT) {
      const rec = await prisma.studentRecord.findUnique({ where: { userId: user.userId }, select: { id: true } });
      return { kind: 'self', studentId: rec?.id ?? null };
    }
  }
  throw new AttendanceError(403, 'forbidden', 'You do not have access to attendance.');
}

function scopeWhere(scope: Scope): Prisma.StudentRecordWhereInput {
  switch (scope.kind) {
    case 'all':        return {};
    case 'self':       return { id: scope.studentId ?? '__none__' };
    case 'department': return { departmentId: { in: scope.departmentIds } };
    case 'instructor': return {
      enrollments: { some: {
        status: { in: ['ACTIVE', 'FORCE_ADDED'] },
        courseOffering: { instructorId: scope.instructorRecordId ?? '__none__' },
      } },
    };
  }
}

export async function studentInScope(scope: Scope, studentId: string): Promise<boolean> {
  return (await prisma.studentRecord.count({ where: { AND: [scopeWhere(scope), { id: studentId }] } })) > 0;
}

// ── Totals ────────────────────────────────────────────────────────────────────

export interface Totals { classDays: number; present: number; late: number; absent: number; rate: number | null }

interface TotalsInput {
  records:      Map<string, AttendanceStatus>;
  from:         string;              // first date considered (inclusive)
  to:           string;              // last date considered (inclusive)
  today:        string;
  trackingFrom: string | null;
  regDate:      string;
  classDays:    Set<number>;
  /** Days with no class for this student (date → reason) */
  closed?:      Map<string, string | null>;
}

export function computeTotals(i: TotalsInput): Totals {
  const t: Totals = { classDays: 0, present: 0, late: 0, absent: 0, rate: null };
  const last = i.to < i.today ? i.to : i.today;
  for (let d = i.from; d <= last; d = addDays(d, 1)) {
    const status = i.records.get(d);
    if (status) {
      t.classDays++;
      if (status === AttendanceStatus.PRESENT) t.present++;
      else if (status === AttendanceStatus.LATE) t.late++;
      else if (status === AttendanceStatus.ABSENT) t.absent++;
      else t.classDays--; // EXCUSED (not used by daily attendance) is not counted
      continue;
    }
    if (i.closed?.has(d)) continue; // no class that day: not absent, not counted
    if (d < i.today && i.classDays.has(isoWeekday(d)) && i.trackingFrom && d >= i.trackingFrom && d >= i.regDate) {
      t.classDays++;
      t.absent++;
    }
  }
  t.rate = t.classDays > 0 ? Math.round(((t.present + t.late) * 100) / t.classDays) : null;
  return t;
}

async function trackingFrom(): Promise<string | null> {
  const agg = await prisma.dailyAttendance.aggregate({ _min: { date: true } });
  return agg._min.date ? dateKey(agg._min.date) : null;
}

/**
 * Keeps StudentRecord.attendance in step. Called after every save or delete of
 * one of the student's daily attendance rows (all writes go through this module
 * or checkIn.ts, which both call it).
 */
export async function recalcStudentAttendance(studentId: string): Promise<number | null> {
  const [settings, student, from] = await Promise.all([
    getSettings(),
    prisma.studentRecord.findUnique({ where: { id: studentId }, select: { admittedAt: true, department: { select: { id: true, parentId: true } } } }),
    trackingFrom(),
  ]);
  if (!student) return null;
  const today = localDate(clock.now(), settings.timezone);
  let rate: number | null = null;
  if (from) {
    const rows = await prisma.dailyAttendance.findMany({ where: { studentId, sessionId: '' }, select: { date: true, status: true } });
    rate = computeTotals({
      records:      new Map(rows.map(r => [dateKey(r.date), r.status])),
      from, to: today, today, trackingFrom: from,
      regDate:      localDate(student.admittedAt, settings.timezone),
      classDays:    new Set(settings.checkInDays),
      closed:       await closedDaysFor(student.department, from, today),
    }).rate;
  }
  await prisma.studentRecord.update({ where: { id: studentId }, data: { attendance: rate } });
  return rate;
}

// ── Matrix ────────────────────────────────────────────────────────────────────

const recordSelect = {
  date: true, status: true, method: true, checkedInAt: true, updatedAt: true,
  markedBy: { select: { fullName: true } },
} satisfies Prisma.DailyAttendanceSelect;

type RecordRow = Prisma.DailyAttendanceGetPayload<{ select: typeof recordSelect }>;

export function serializeRecord(r: RecordRow) {
  return {
    status:      r.status.toLowerCase() as 'present' | 'late' | 'absent',
    method:      r.method.toLowerCase() as 'qr' | 'manual',
    checkedInAt: r.checkedInAt?.toISOString() ?? null,
    markedBy:    r.markedBy?.fullName ?? null,
    updatedAt:   r.updatedAt.toISOString(),
  };
}

export async function getMatrix(user: ScopeUser, yearParam: unknown) {
  const settings = await getSettings();
  const now = clock.now();
  const today = localDate(now, settings.timezone);
  const year = /^\d{4}$/.test(String(yearParam ?? '')) ? Number(yearParam) : Number(today.slice(0, 4));
  if (year < 2000 || year > 2100) throw new AttendanceError(400, 'validation', 'Year must be between 2000 and 2100.');
  const scope = await resolveScope(user);
  const from = `${year}-01-01`, to = `${year}-12-31`;

  const [students, tracking] = await Promise.all([
    prisma.studentRecord.findMany({
      where:   scopeWhere(scope),
      orderBy: { user: { fullName: 'asc' } },
      select: {
        id: true, studentId: true, status: true, admittedAt: true,
        user: { select: { fullName: true } },
        department: { select: { id: true, parentId: true } },
        dailyAttendance: {
          where:  { sessionId: '', date: { gte: dateOnly(from), lte: dateOnly(to) } },
          select: recordSelect,
        },
      },
    }),
    trackingFrom(),
  ]);
  const closures = await closuresBetween(from, to);

  const classDays = new Set(settings.checkInDays);
  return {
    year, today, timezone: settings.timezone,
    trackingFrom: tracking,
    classDays: settings.checkInDays,
    hours: { opens: settings.checkInOpens, closes: settings.checkInCloses, lateAfter: settings.lateAfter, text: settings.hours },
    canMark: scope.kind === 'all' || scope.kind === 'instructor',
    linked:  scope.kind !== 'self' || !!scope.studentId,
    students: students.map(s => {
      const regDate = localDate(s.admittedAt, settings.timezone);
      const records: Record<string, ReturnType<typeof serializeRecord>> = {};
      for (const r of s.dailyAttendance) records[dateKey(r.date)] = serializeRecord(r);
      const closed = applicableClosures(closures, s.department);
      return {
        id: s.id, studentNumber: s.studentId, name: s.user.fullName, status: s.status, regDate, records,
        closedDays: Object.fromEntries(closed),
        totals: computeTotals({
          records: new Map(s.dailyAttendance.map(r => [dateKey(r.date), r.status])),
          from, to, today, trackingFrom: tracking, regDate, classDays, closed,
        }),
      };
    }),
  };
}

// ── Manual marking (staff) ────────────────────────────────────────────────────

const MARK_STATUS: Record<string, AttendanceStatus | 'clear'> = {
  present: AttendanceStatus.PRESENT, late: AttendanceStatus.LATE, absent: AttendanceStatus.ABSENT, clear: 'clear',
};

export async function markDay(user: ScopeUser, body: unknown) {
  const scope = await resolveScope(user);
  if (scope.kind === 'self' || scope.kind === 'department') {
    throw new AttendanceError(403, 'forbidden', 'Only instructors and administrators can mark attendance.');
  }

  const { studentId, date, status } = (body ?? {}) as Record<string, unknown>;
  const target = typeof status === 'string' ? MARK_STATUS[status.toLowerCase()] : undefined;
  if (typeof studentId !== 'string' || !studentId) throw new AttendanceError(400, 'validation', 'studentId is required.');
  if (!isDateString(date)) throw new AttendanceError(400, 'validation', 'date must be YYYY-MM-DD.');
  if (!target) throw new AttendanceError(400, 'validation', 'status must be present, late, absent or clear.');

  const settings = await getSettings();
  const today = localDate(clock.now(), settings.timezone);
  if (date > today) throw new AttendanceError(422, 'future_date', 'You cannot mark attendance for a future date.');
  if (!(await studentInScope(scope, studentId))) {
    throw new AttendanceError(403, 'forbidden', 'You can only mark attendance for your own students.');
  }

  const key = { studentId_date_sessionId: { studentId, date: dateOnly(date), sessionId: '' } };
  const write = () => prisma.$transaction(async tx => {
    const existing = await tx.dailyAttendance.findUnique({ where: key, select: { id: true, status: true } });
    if (target === 'clear') {
      if (existing) await tx.dailyAttendance.delete({ where: { id: existing.id } });
      return null;
    }
    if (existing) {
      if (existing.status === target) return tx.dailyAttendance.findUnique({ where: { id: existing.id }, select: recordSelect });
      // A corrected QR record becomes manual but keeps its check-in time.
      return tx.dailyAttendance.update({
        where: { id: existing.id },
        data:  { status: target, method: AttendanceMethod.MANUAL, instructorId: user.userId },
        select: recordSelect,
      });
    }
    return tx.dailyAttendance.create({
      data: { studentId, date: dateOnly(date), sessionId: '', status: target, method: AttendanceMethod.MANUAL, instructorId: user.userId },
      select: recordSelect,
    });
  });

  let saved: RecordRow | null;
  try {
    saved = await write();
  } catch (e) {
    // Two staff marking the same empty day at once: the loser retries as an update.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') saved = await write();
    else throw e;
  }

  await recalcStudentAttendance(studentId);

  // Totals for the year of the marked date, same rules as the matrix.
  const year = date.slice(0, 4);
  const [student, tracking, rows] = await Promise.all([
    prisma.studentRecord.findUnique({ where: { id: studentId }, select: { admittedAt: true, attendance: true, department: { select: { id: true, parentId: true } } } }),
    trackingFrom(),
    prisma.dailyAttendance.findMany({
      where:  { studentId, sessionId: '', date: { gte: dateOnly(`${year}-01-01`), lte: dateOnly(`${year}-12-31`) } },
      select: { date: true, status: true },
    }),
  ]);
  return {
    studentId, date,
    record: saved ? serializeRecord(saved) : null,
    attendance: student?.attendance ?? null,
    totals: computeTotals({
      records: new Map(rows.map(r => [dateKey(r.date), r.status])),
      from: `${year}-01-01`, to: `${year}-12-31`, today, trackingFrom: tracking,
      regDate: localDate(student!.admittedAt, settings.timezone),
      classDays: new Set(settings.checkInDays),
      closed: await closedDaysFor(student!.department, `${year}-01-01`, `${year}-12-31`),
    }),
  };
}
