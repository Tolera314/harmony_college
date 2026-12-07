/**
 * Daily QR + GPS attendance — feature tests with a frozen clock.
 *
 * The suite runs against the configured database, so it saves the settings
 * row and the currently active QR code first and restores both at the end.
 * Each scenario uses its own fresh student so rate limits and the
 * impossible-travel check never leak between tests.
 */
import request from 'supertest';
import crypto from 'crypto';
import { Role, AccountStatus, StudentStatus, AttendanceQrStatus } from '@prisma/client';
import testApp from './testApp';
import { prisma } from '../lib/prisma';
import { signAccessToken } from '../lib/auth';
import { clock } from '../services/dailyAttendance/time';
import { qrPrefix } from '../services/dailyAttendance/config';
import { decryptToken, hashToken } from '../services/dailyAttendance/qrToken';

const DOMAIN = '.dqa.test@harmony.edu.et';
const TZ = 'Africa/Addis_Ababa'; // UTC+3, no DST

// 2030-03-04 is a Monday. Local time = UTC + 3h.
const at = (localDate: string, localHM: string) => new Date(`${localDate}T${localHM}:00+03:00`);
const MON = '2030-03-04';
const SUN = '2030-03-03';

const CAMPUS = { latitude: 9.03, longitude: 38.74 };
const NEAR   = { latitude: 9.0302, longitude: 38.7401 };  // ~25 m away
const FAR_1KM = { latitude: 9.0399, longitude: 38.74 };   // ~1.1 km north

let now = at(MON, '08:30');
const setNow = (d: Date) => { now = d; };

const app = () => request(testApp);

describe('Daily QR + GPS attendance', () => {
  jest.setTimeout(120_000);

  let adminCookie: string, instructorCookie: string, otherInstructorCookie: string, hodCookie: string;
  let adminUserId: string;
  let deptId: string, programId: string, offeringId: string;
  let token: string;
  let savedSettings: Awaited<ReturnType<typeof prisma.attendanceSettings.findUnique>>;
  let originalActiveId: string | null = null;
  let seq = 0;

  // ── helpers ────────────────────────────────────────────────────────────────

  async function makeUser(role: Role, label: string) {
    const user = await prisma.user.create({
      data: {
        fullName: `${label} ${role}`, email: `${label}-${crypto.randomUUID().slice(0, 8)}${DOMAIN}`,
        role, roles: [role], status: AccountStatus.ACTIVE, emailVerified: true, profileCompleted: true,
      },
    });
    const session = await prisma.session.create({
      data: { userId: user.id, refreshTokenHash: crypto.randomUUID(), expiresAt: new Date(Date.now() + 3_600_000), lastUsedAt: new Date() },
    });
    const jwt = await signAccessToken({
      userId: user.id, sessionId: session.id, email: user.email, role, roles: [role],
      status: user.status, profileCompleted: true,
    });
    return { user, cookie: `accessToken=${jwt}` };
  }

  async function makeStudent(opts: { status?: StudentStatus; admittedAt?: Date; enrol?: boolean } = {}) {
    const { user, cookie } = await makeUser(Role.STUDENT, `student${++seq}`);
    const rec = await prisma.studentRecord.create({
      data: {
        userId: user.id, studentId: `DQA-${crypto.randomUUID().slice(0, 10)}`,
        programId, departmentId: deptId,
        status: opts.status ?? StudentStatus.ACTIVE,
        admittedAt: opts.admittedAt ?? at('2030-01-01', '09:00'),
      },
    });
    if (opts.enrol !== false) {
      await prisma.enrollment.create({ data: { studentRecordId: rec.id, courseOfferingId: offeringId } });
    }
    return { user, cookie, studentId: rec.id };
  }

  const reading = (where = NEAR, overrides: Record<string, unknown> = {}) => ({
    latitude: where.latitude, longitude: where.longitude, accuracy: 12,
    locationTimestamp: now.getTime() - 2_000, ...overrides,
  });

  const checkIn = (cookie: string, body: Record<string, unknown>) =>
    app().post('/api/student/attendance/check-in').set('Cookie', cookie).send(body);

  const settingsBody = (overrides: Record<string, unknown> = {}) => ({
    ...CAMPUS, radiusM: 100, maxAccuracyM: 50, maxLocationAgeS: 60, timezone: TZ,
    checkInOpens: '06:00', checkInCloses: '18:00', lateAfter: '08:45', checkInDays: [1, 2, 3, 4, 5, 6],
    ...overrides,
  });

  const generate = async () => {
    const res = await app().post('/api/attendance-qr').set('Cookie', adminCookie);
    expect(res.status).toBe(201);
    token = res.body.token;
    return res.body;
  };

  // ── setup / teardown ───────────────────────────────────────────────────────

  async function cleanup() {
    const users = await prisma.user.findMany({ where: { email: { contains: DOMAIN } }, select: { id: true } });
    const ids = users.map(u => u.id);
    await prisma.attendanceQrCode.deleteMany({ where: { createdById: { in: ids } } });
    await prisma.attendanceClosedDay.deleteMany({ where: { createdById: { in: ids } } });
    await prisma.attendanceQrCode.updateMany({ where: { deactivatedById: { in: ids } }, data: { deactivatedById: null } });
    await prisma.attendanceSettings.updateMany({ where: { updatedBy: { in: ids } }, data: { updatedBy: null } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } }); // cascades records, check-ins, sessions
    await prisma.courseOffering.deleteMany({ where: { course: { code: 'DQA101' } } });
    await prisma.course.deleteMany({ where: { code: 'DQA101' } });
    await prisma.semester.deleteMany({ where: { name: 'DQA Test Semester' } });
    await prisma.academicYear.deleteMany({ where: { name: 'DQA-2030' } });
    await prisma.program.deleteMany({ where: { code: 'DQA_PROG' } });
    await prisma.department.deleteMany({ where: { code: 'DQA_TEST' } });
  }

  beforeAll(async () => {
    jest.spyOn(clock, 'now').mockImplementation(() => new Date(now));
    await cleanup();

    savedSettings = await prisma.attendanceSettings.findUnique({ where: { id: 1 } });
    originalActiveId = (await prisma.attendanceQrCode.findFirst({ where: { activeSlot: 1 }, select: { id: true } }))?.id ?? null;

    const dept = await prisma.department.create({ data: { name: 'DQA Test Dept', code: 'DQA_TEST', isActive: true } });
    deptId = dept.id;
    programId = (await prisma.program.create({ data: { name: 'DQA Program', code: 'DQA_PROG', departmentId: deptId } })).id;
    const year = await prisma.academicYear.create({ data: { name: 'DQA-2030', startDate: new Date('2030-01-01'), endDate: new Date('2030-12-31') } });
    const sem = await prisma.semester.create({ data: {
      name: 'DQA Test Semester', academicYearId: year.id,
      startDate: new Date('2030-01-01'), endDate: new Date('2030-06-30'),
      registrationStart: new Date('2029-12-01'), registrationEnd: new Date('2030-01-15'), addDropDeadline: new Date('2030-01-20'),
    } });
    const course = await prisma.course.create({ data: { code: 'DQA101', name: 'DQA Course', departmentId: deptId } });

    const a = await makeUser(Role.ADMIN, 'admin');
    adminCookie = a.cookie; adminUserId = a.user.id;
    const i = await makeUser(Role.INSTRUCTOR, 'instructor');
    instructorCookie = i.cookie;
    const instr = await prisma.instructorRecord.create({ data: { userId: i.user.id, employeeId: `DQA-EMP-${crypto.randomUUID().slice(0, 6)}`, departmentId: deptId } });
    const o = await makeUser(Role.INSTRUCTOR, 'otherinstructor');
    otherInstructorCookie = o.cookie;
    await prisma.instructorRecord.create({ data: { userId: o.user.id, employeeId: `DQA-EMP-${crypto.randomUUID().slice(0, 6)}`, departmentId: deptId } });
    const h = await makeUser(Role.DEPARTMENT_HEAD, 'hod');
    hodCookie = h.cookie;
    await prisma.departmentHeadRecord.create({ data: { userId: h.user.id, employeeId: `DQA-HOD-${crypto.randomUUID().slice(0, 6)}`, departmentId: deptId } });
    offeringId = (await prisma.courseOffering.create({ data: { courseId: course.id, semesterId: sem.id, instructorId: instr.id, status: 'ACTIVE' } })).id;

    setNow(at(MON, '08:30'));
    const res = await app().put('/api/attendance-settings').set('Cookie', adminCookie).send(settingsBody());
    expect(res.status).toBe(200);
    await generate();
  });

  afterAll(async () => {
    await cleanup();
    if (savedSettings) {
      const { id: _id, updatedAt: _u, checkInDays, ...rest } = savedSettings;
      await prisma.attendanceSettings.update({ where: { id: 1 }, data: { ...rest, checkInDays: checkInDays as number[] } });
    }
    if (originalActiveId && !(await prisma.attendanceQrCode.findFirst({ where: { activeSlot: 1 } }))) {
      await prisma.attendanceQrCode.update({
        where: { id: originalActiveId },
        data: { status: AttendanceQrStatus.ACTIVE, activeSlot: 1, deactivatedAt: null, deactivatedById: null },
      });
    }
    jest.restoreAllMocks();
    await prisma.$disconnect();
  });

  // ── happy path ─────────────────────────────────────────────────────────────

  test('check-in before late_after is Present, after it is Late; records are qr + audited', async () => {
    setNow(at(MON, '08:30'));
    const early = await makeStudent();
    const r1 = await checkIn(early.cookie, { qr: token, ...reading() });
    expect(r1.status).toBe(201);
    expect(r1.body.record).toMatchObject({ status: 'present', method: 'qr', date: MON });
    expect(r1.body.distanceM).toBeLessThan(100);

    setNow(at(MON, '09:00'));
    const late = await makeStudent();
    // The QR image encodes a link — accept that too.
    const r2 = await checkIn(late.cookie, { qr: `https://example.org/attend?code=${token}`, ...reading() });
    expect(r2.status).toBe(201);
    expect(r2.body.record.status).toBe('late');

    const rows = await prisma.dailyAttendance.findMany({ where: { studentId: { in: [early.studentId, late.studentId] } } });
    expect(rows.map(r => r.method)).toEqual(['QR', 'QR']);
    expect(rows.every(r => r.checkedInAt)).toBe(true);
    const audit = await prisma.attendanceCheckIn.findFirst({ where: { studentId: early.studentId } });
    expect(audit).toMatchObject({ result: 'ACCEPTED', attendanceRecordId: rows.find(r => r.studentId === early.studentId)!.id });
    expect(audit!.distanceM).toBeGreaterThan(0);
  });

  test('a second scan the same day is 409 and still one record', async () => {
    setNow(at(MON, '08:00'));
    const s = await makeStudent();
    expect((await checkIn(s.cookie, { qr: token, ...reading() })).status).toBe(201);
    setNow(at(MON, '08:05'));
    const again = await checkIn(s.cookie, { qr: token, ...reading() });
    expect(again.status).toBe(409);
    expect(again.body.reason).toBe('already_checked_in');
    expect(await prisma.dailyAttendance.count({ where: { studentId: s.studentId } })).toBe(1);
  });

  // ── regenerate / deactivate ────────────────────────────────────────────────

  test('regenerate: old code is qr_replaced, new code works, history counts are right', async () => {
    setNow(at(MON, '10:00'));
    const oldToken = token;
    const a = await makeStudent();
    expect((await checkIn(a.cookie, { qr: oldToken, ...reading() })).status).toBe(201);

    await generate();
    const b = await makeStudent();
    const stale = await checkIn(b.cookie, { qr: oldToken, ...reading() });
    expect(stale.status).toBe(422);
    expect(stale.body.reason).toBe('qr_replaced');
    expect((await checkIn(b.cookie, { qr: token, ...reading() })).status).toBe(201);
    const c = await makeStudent();
    expect((await checkIn(c.cookie, { qr: token, ...reading() })).status).toBe(201);

    const overview = await app().get('/api/attendance-qr').set('Cookie', adminCookie);
    expect(overview.status).toBe(200);
    const [current, previous] = overview.body.history;
    expect(current).toMatchObject({ status: 'active', acceptedCheckIns: 2 });
    expect(previous.status).toBe('replaced');
    expect(previous.acceptedCheckIns).toBeGreaterThanOrEqual(1);
    expect(await prisma.attendanceQrCode.count({ where: { activeSlot: 1 } })).toBe(1);
  });

  test('deactivate: qr_inactive, today shows no_qr, second deactivate is 404', async () => {
    setNow(at(MON, '10:30'));
    expect((await app().post('/api/attendance-qr/deactivate').set('Cookie', adminCookie)).status).toBe(200);
    const s = await makeStudent();
    const res = await checkIn(s.cookie, { qr: token, ...reading() });
    expect(res.status).toBe(422);
    expect(res.body.reason).toBe('qr_inactive');
    const today = await app().get('/api/student/attendance/today').set('Cookie', s.cookie);
    expect(today.body).toMatchObject({ open: false, closedReason: 'no_qr', linked: true, record: null });
    expect((await app().post('/api/attendance-qr/deactivate').set('Cookie', adminCookie)).status).toBe(404);
    await generate();
    expect((await app().get('/api/student/attendance/today').set('Cookie', s.cookie)).body.open).toBe(true);
  });

  // ── location rejections ────────────────────────────────────────────────────

  test.each([
    ['missing',      { latitude: undefined },                     'location_missing'],
    ['0,0',          { latitude: 0, longitude: 0 },                'location_suspicious'],
    ['zero accuracy',{ accuracy: 0 },                              'location_suspicious'],
    ['inaccurate',   { accuracy: 80 },                             'location_inaccurate'],
    ['stale',        { locationTimestamp: -120_000 },              'location_stale'],
    ['future',       { locationTimestamp: +60_000 },               'location_suspicious'],
  ])('rejects a %s reading', async (_label, overrides, reason) => {
    setNow(at(MON, '11:00'));
    const s = await makeStudent();
    const body: Record<string, unknown> = { qr: token, ...reading() };
    for (const [k, v] of Object.entries(overrides)) {
      body[k] = k === 'locationTimestamp' ? now.getTime() + (v as number) : v;
    }
    const res = await checkIn(s.cookie, body);
    expect(res.status).toBe(422);
    expect(res.body.reason).toBe(reason);
    expect(res.body.error).toEqual(expect.any(String));
    expect(await prisma.attendanceCheckIn.count({ where: { userId: s.user.id, result: 'REJECTED', reason } })).toBe(1);
    expect(await prisma.dailyAttendance.count({ where: { studentId: s.studentId } })).toBe(0);
  });

  test('out of range tells the student how far away they are', async () => {
    setNow(at(MON, '11:00'));
    const s = await makeStudent();
    const res = await checkIn(s.cookie, { qr: token, ...reading(FAR_1KM) });
    expect(res.status).toBe(422);
    expect(res.body.reason).toBe('out_of_range');
    expect(res.body.error).toMatch(/about 1\.1 km from .+\. Check-in only works within 100 m\./);
  });

  test('impossible travel is rejected as suspicious', async () => {
    setNow(at(MON, '11:00'));
    const s = await makeStudent();
    // 50 km away …
    await checkIn(s.cookie, { qr: token, ...reading({ latitude: 9.48, longitude: 38.74 }) });
    // … then on campus one minute later.
    setNow(new Date(now.getTime() + 60_000));
    const res = await checkIn(s.cookie, { qr: token, ...reading() });
    expect(res.status).toBe(422);
    expect(res.body.reason).toBe('location_suspicious');
  });

  // ── other rejections ───────────────────────────────────────────────────────

  test('not_configured when the campus location is not set', async () => {
    setNow(at(MON, '11:00'));
    await prisma.attendanceSettings.update({ where: { id: 1 }, data: { latitude: null, longitude: null } });
    try {
      const s = await makeStudent();
      const res = await checkIn(s.cookie, { qr: token, ...reading() });
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('not_configured');
      expect((await app().get('/api/student/attendance/today').set('Cookie', s.cookie)).body.closedReason).toBe('not_configured');
    } finally {
      await app().put('/api/attendance-settings').set('Cookie', adminCookie).send(settingsBody());
    }
  });

  test.each([
    ['unknown token with our prefix', () => `${qrPrefix()}${'A'.repeat(43)}`],
    ['foreign link',                  () => 'https://evil.example/attend?code=ABC'],
    ['too long',                      () => `${qrPrefix()}${'A'.repeat(130)}`],
    ['plain text',                    () => 'hello'],
  ])('forged code (%s) is qr_invalid', async (_l, qr) => {
    setNow(at(MON, '11:00'));
    const s = await makeStudent();
    const res = await checkIn(s.cookie, { qr: qr(), ...reading() });
    expect(res.status).toBe(422);
    expect(res.body.reason).toBe('qr_invalid');
  });

  test.each([
    ['Sunday',      () => at(SUN, '09:00')],
    ['after hours', () => at(MON, '19:00')],
    ['before open', () => at(MON, '05:30')],
  ])('outside_hours on %s', async (_l, when) => {
    setNow(when());
    const s = await makeStudent();
    const res = await checkIn(s.cookie, { qr: token, ...reading() });
    expect(res.status).toBe(422);
    expect(res.body.reason).toBe('outside_hours');
    expect((await app().get('/api/student/attendance/today').set('Cookie', s.cookie)).body.closedReason).toBe('outside_hours');
  });

  test('graduated student is not_eligible; unlinked account is not_linked; other roles are 403', async () => {
    setNow(at(MON, '11:00'));
    const grad = await makeStudent({ status: StudentStatus.GRADUATED });
    const g = await checkIn(grad.cookie, { qr: token, ...reading() });
    expect([g.status, g.body.reason]).toEqual([403, 'not_eligible']);

    const unlinked = await makeUser(Role.STUDENT, 'unlinked');
    const u = await checkIn(unlinked.cookie, { qr: token, ...reading() });
    expect([u.status, u.body.reason]).toEqual([403, 'not_linked']);
    expect((await app().get('/api/student/attendance/today').set('Cookie', unlinked.cookie)).body.linked).toBe(false);

    expect((await checkIn(instructorCookie, { qr: token, ...reading() })).status).toBe(403);
    expect((await checkIn(adminCookie, { qr: token, ...reading() })).status).toBe(403);
  });

  test('rate limit: the 7th attempt in a minute is 429', async () => {
    setNow(at(MON, '11:00'));
    const s = await makeStudent();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await checkIn(s.cookie, { qr: 'junk', ...reading() })).status);
    expect(statuses.slice(0, 6).every(st => st === 422)).toBe(true);
    expect(statuses[6]).toBe(429);
  });

  // ── admin-only management ──────────────────────────────────────────────────

  test.each([
    ['0,0',               { latitude: 0, longitude: 0 }],
    ['latitude > 90',     { latitude: 91 }],
    ['radius too small',  { radiusM: 10 }],
    ['accuracy too big',  { maxAccuracyM: 900 }],
    ['age too short',     { maxLocationAgeS: 5 }],
    ['bad time',          { checkInOpens: '6am' }],
    ['opens after close', { checkInOpens: '18:00', checkInCloses: '06:00' }],
    ['no days',           { checkInDays: [] }],
    ['day 8',             { checkInDays: [8] }],
    ['bad time zone',     { timezone: 'Mars/Olympus' }],
  ])('settings validation rejects %s', async (_l, overrides) => {
    const res = await app().put('/api/attendance-settings').set('Cookie', adminCookie).send(settingsBody(overrides));
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
  });

  test('only admins manage codes and settings; instructors can only display the code', async () => {
    for (const cookie of [instructorCookie]) {
      expect((await app().post('/api/attendance-qr').set('Cookie', cookie)).status).toBe(403);
      expect((await app().post('/api/attendance-qr/deactivate').set('Cookie', cookie)).status).toBe(403);
      expect((await app().put('/api/attendance-settings').set('Cookie', cookie).send(settingsBody())).status).toBe(403);
      expect((await app().get('/api/attendance-check-ins').set('Cookie', cookie)).status).toBe(403);
      const active = await app().get('/api/attendance-qr/active').set('Cookie', cookie);
      expect(active.status).toBe(200);
      expect(active.body.active.token).toBe(token);
    }
    const s = await makeStudent();
    expect((await app().get('/api/attendance-qr/active').set('Cookie', s.cookie)).status).toBe(403);
    expect((await app().get('/api/attendance-qr').set('Cookie', s.cookie)).status).toBe(403);
  });

  test('the token is stored encrypted and never appears in the history or audit log', async () => {
    const row = await prisma.attendanceQrCode.findFirst({ where: { activeSlot: 1 } });
    expect(row!.token).not.toContain(token);
    expect(row!.tokenHash).toBe(hashToken(token));
    expect(decryptToken(row!.token)).toBe(token);

    const overview = await app().get('/api/attendance-qr').set('Cookie', adminCookie);
    expect(overview.body.active.token).toBe(token);
    expect(JSON.stringify(overview.body.history)).not.toContain(token);
    const log = await app().get('/api/attendance-check-ins').set('Cookie', adminCookie);
    expect(log.status).toBe(200);
    expect(log.body.checkIns.length).toBeGreaterThan(0);
    expect(JSON.stringify(log.body)).not.toContain(token.slice(qrPrefix().length));
  });

  test('audit log filters by local date and result', async () => {
    const all = await app().get(`/api/attendance-check-ins?date=${MON}`).set('Cookie', adminCookie);
    const rejected = await app().get(`/api/attendance-check-ins?date=${MON}&result=rejected`).set('Cookie', adminCookie);
    expect(rejected.body.checkIns.every((c: { result: string }) => c.result === 'rejected')).toBe(true);
    expect(rejected.body.checkIns.length).toBeLessThan(all.body.checkIns.length);
    const other = await app().get('/api/attendance-check-ins?date=2030-03-05').set('Cookie', adminCookie);
    expect(other.body.checkIns.filter((c: { name: string }) => c.name.includes('student'))).toHaveLength(0);
  });

  // ── matrix ─────────────────────────────────────────────────────────────────

  test('a scan shows up at once for the student, the admin and the instructor', async () => {
    setNow(at(MON, '08:10'));
    const s = await makeStudent();
    expect((await checkIn(s.cookie, { qr: token, ...reading() })).status).toBe(201);

    for (const cookie of [s.cookie, adminCookie, instructorCookie]) {
      const m = await app().get('/api/attendance/matrix?year=2030').set('Cookie', cookie);
      expect(m.status).toBe(200);
      const row = m.body.students.find((x: { id: string }) => x.id === s.studentId);
      expect(row.records[MON]).toMatchObject({ status: 'present', method: 'qr' });
    }
    const own = await app().get('/api/attendance/matrix?year=2030').set('Cookie', s.cookie);
    expect(own.body.students).toHaveLength(1);
    expect(own.body.canMark).toBe(false);
    const other = await app().get('/api/attendance/matrix?year=2030').set('Cookie', otherInstructorCookie);
    expect(other.body.students.find((x: { id: string }) => x.id === s.studentId)).toBeUndefined();
  });

  test('a past class day with no record counts as absent; today and Sunday do not', async () => {
    setNow(at(MON, '12:00'));
    // Make sure tracking started on/before 2030-02-27 whatever else is in the DB.
    const anchor = await makeStudent({ admittedAt: at('2030-02-20', '09:00') });
    expect((await app().post('/api/attendance/matrix/mark').set('Cookie', adminCookie)
      .send({ studentId: anchor.studentId, date: '2030-02-26', status: 'present' })).status).toBe(200);

    const s = await makeStudent({ admittedAt: at('2030-02-27', '09:00') });
    const m = await app().get('/api/attendance/matrix?year=2030').set('Cookie', adminCookie);
    const row = m.body.students.find((x: { id: string }) => x.id === s.studentId);
    // Wed 27, Thu 28, Fri 1, Sat 2 → absent; Sun 3 is not a class day; Mon 4 (today) stays open.
    expect(row.totals).toEqual({ classDays: 4, present: 0, late: 0, absent: 4, rate: 0 });
    expect(row.records).toEqual({});
  });

  test('marking, correcting and clearing a day update the rate and students.attendance', async () => {
    setNow(at(MON, '12:00'));
    const anchor = await makeStudent({ admittedAt: at('2030-02-20', '09:00') });
    await app().post('/api/attendance/matrix/mark').set('Cookie', adminCookie)
      .send({ studentId: anchor.studentId, date: '2030-02-26', status: 'present' });

    setNow(at(MON, '08:20'));
    const s = await makeStudent({ admittedAt: at('2030-03-01', '09:00') }); // Fri 1, Sat 2 → 2 past class days
    expect((await checkIn(s.cookie, { qr: token, ...reading() })).status).toBe(201); // today: present (QR)
    setNow(at(MON, '12:00'));

    const mark = (date: string, status: string, cookie = instructorCookie) =>
      app().post('/api/attendance/matrix/mark').set('Cookie', cookie).send({ studentId: s.studentId, date, status });

    // Fri present, Sat implied absent, Mon present → 2/3 = 67
    let r = await mark('2030-03-01', 'present');
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ status: 'present', method: 'manual', markedBy: expect.stringContaining('instructor') });
    expect(r.body.totals).toEqual({ classDays: 3, present: 2, late: 0, absent: 1, rate: 67 });
    expect((await prisma.studentRecord.findUnique({ where: { id: s.studentId } }))!.attendance).toBe(67);

    // Correct Sat to late → 3/3 = 100
    r = await mark('2030-03-02', 'late');
    expect(r.body.totals).toEqual({ classDays: 3, present: 2, late: 1, absent: 0, rate: 100 });
    expect((await prisma.studentRecord.findUnique({ where: { id: s.studentId } }))!.attendance).toBe(100);

    // Staff change today's QR record: method → manual, check-in time kept
    const qrRow = await prisma.dailyAttendance.findFirst({ where: { studentId: s.studentId, method: 'QR' } });
    r = await mark(MON, 'absent');
    expect(r.body.record).toMatchObject({ status: 'absent', method: 'manual', checkedInAt: qrRow!.checkedInAt!.toISOString() });
    expect(r.body.totals.rate).toBe(67);

    // Clear Sat → implied absent again
    r = await mark('2030-03-02', 'clear');
    expect(r.body.record).toBeNull();
    expect(r.body.totals).toEqual({ classDays: 3, present: 1, late: 0, absent: 2, rate: 33 });
    expect((await prisma.studentRecord.findUnique({ where: { id: s.studentId } }))!.attendance).toBe(33);
  });

  test('instructors mark only their own students, nobody marks the future, students cannot mark', async () => {
    setNow(at(MON, '12:00'));
    const mine = await makeStudent();
    const notMine = await makeStudent({ enrol: false });
    const post = (cookie: string, body: object) => app().post('/api/attendance/matrix/mark').set('Cookie', cookie).send(body);

    expect((await post(instructorCookie, { studentId: notMine.studentId, date: MON, status: 'present' })).status).toBe(403);
    expect((await post(otherInstructorCookie, { studentId: mine.studentId, date: MON, status: 'present' })).status).toBe(403);
    const future = await post(adminCookie, { studentId: mine.studentId, date: '2030-03-05', status: 'present' });
    expect([future.status, future.body.reason]).toEqual([422, 'future_date']);
    expect((await post(instructorCookie, { studentId: mine.studentId, date: MON, status: 'maybe' })).status).toBe(400);
    expect((await post(mine.cookie, { studentId: mine.studentId, date: MON, status: 'present' })).status).toBe(403);
    expect((await post(adminCookie, { studentId: notMine.studentId, date: MON, status: 'present' })).status).toBe(200);
  });

  // ── closed days (no class) ─────────────────────────────────────────────────

  const closeDays = (cookie: string, body: object) => app().post('/api/attendance/closed-days').set('Cookie', cookie).send(body);
  const studentRow = async (studentId: string) =>
    (await app().get('/api/attendance/matrix?year=2030').set('Cookie', adminCookie)).body.students.find((x: { id: string }) => x.id === studentId);

  test('an HOD-closed day is not absent and not counted, so 100% is reachable', async () => {
    setNow(at(MON, '12:00'));
    const anchor = await makeStudent({ admittedAt: at('2030-02-20', '09:00') });
    await app().post('/api/attendance/matrix/mark').set('Cookie', adminCookie).send({ studentId: anchor.studentId, date: '2030-02-26', status: 'present' });

    const s = await makeStudent({ admittedAt: at('2030-02-27', '09:00') });
    for (const d of ['2030-02-27', '2030-02-28', '2030-03-01']) {
      await app().post('/api/attendance/matrix/mark').set('Cookie', adminCookie).send({ studentId: s.studentId, date: d, status: 'present' });
    }
    // Sat 2 March has no record → absent → 3/4
    expect((await studentRow(s.studentId)).totals).toEqual({ classDays: 4, present: 3, late: 0, absent: 1, rate: 75 });

    const closed = await closeDays(hodCookie, { from: '2030-03-02', reason: 'Public holiday' });
    expect(closed.status).toBe(201);
    expect(closed.body).toMatchObject({ created: 1, departmentId: deptId });

    const row = await studentRow(s.studentId);
    expect(row.totals).toEqual({ classDays: 3, present: 3, late: 0, absent: 0, rate: 100 });
    expect(row.closedDays).toEqual({ '2030-03-02': 'Public holiday' });
    expect((await prisma.studentRecord.findUnique({ where: { id: s.studentId } }))!.attendance).toBe(100);

    // Re-opening the day brings the absence back.
    const list = await app().get('/api/attendance/closed-days?year=2030').set('Cookie', hodCookie);
    const id = list.body.closedDays.find((c: { date: string }) => c.date === '2030-03-02').id;
    expect((await app().delete(`/api/attendance/closed-days/${id}`).set('Cookie', hodCookie)).status).toBe(200);
    expect((await studentRow(s.studentId)).totals.rate).toBe(75);
    expect((await prisma.studentRecord.findUnique({ where: { id: s.studentId } }))!.attendance).toBe(75);
  });

  test('check-in is refused on a closed day and today shows class_closed', async () => {
    setNow(at(MON, '08:30'));
    const res = await closeDays(hodCookie, { from: MON, reason: 'Staff training' });
    expect(res.status).toBe(201);
    try {
      const s = await makeStudent();
      const r = await checkIn(s.cookie, { qr: token, ...reading() });
      expect([r.status, r.body.reason]).toEqual([422, 'class_closed']);
      expect(r.body.error).toContain('Staff training');
      const today = await app().get('/api/student/attendance/today').set('Cookie', s.cookie);
      expect(today.body).toMatchObject({ open: false, closedReason: 'class_closed', closedNote: 'Staff training' });
    } finally {
      await prisma.attendanceClosedDay.deleteMany({ where: { date: new Date(`${MON}T00:00:00Z`), departmentId: deptId } });
    }
  });

  test('only admins and HODs manage closed days; an HOD is limited to their own department', async () => {
    const s = await makeStudent();
    expect((await closeDays(instructorCookie, { from: '2030-04-06' })).status).toBe(403);
    expect((await closeDays(s.cookie, { from: '2030-04-06' })).status).toBe(403);
    expect((await closeDays(hodCookie, { from: '2030-04-08', to: '2030-04-06' })).status).toBe(400);

    // An HOD cannot pick another department: it is always their own.
    const own = await closeDays(hodCookie, { from: '2030-04-06', to: '2030-04-07', departmentId: 'someone-else' });
    expect(own.body).toMatchObject({ created: 2, departmentId: deptId });
    expect((await closeDays(hodCookie, { from: '2030-04-06' })).body).toMatchObject({ created: 0, skipped: 1 });

    // College-wide closure by an admin: the HOD sees it but cannot delete it.
    expect((await closeDays(adminCookie, { from: '2030-04-10', reason: 'College closed' })).body.departmentId).toBeNull();
    const list = await app().get('/api/attendance/closed-days?year=2030').set('Cookie', hodCookie);
    const college = list.body.closedDays.find((c: { date: string; departmentId: string | null }) => c.date === '2030-04-10' && c.departmentId === null);
    expect(college).toMatchObject({ canDelete: false });
    expect((await app().delete(`/api/attendance/closed-days/${college.id}`).set('Cookie', hodCookie)).status).toBe(403);
    expect((await app().delete(`/api/attendance/closed-days/${college.id}`).set('Cookie', adminCookie)).status).toBe(200);

    // The HOD can view their department's matrix but not mark it.
    const m = await app().get('/api/attendance/matrix?year=2030').set('Cookie', hodCookie);
    expect(m.status).toBe(200);
    expect(m.body.canMark).toBe(false);
    expect(m.body.students.some((x: { id: string }) => x.id === s.studentId)).toBe(true);
  });
});
