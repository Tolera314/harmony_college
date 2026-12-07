/**
 * Student fees — schedule engine + Finance Office / student API.
 * Creates its own department, program, users and students, and removes them afterwards.
 */
import request from 'supertest';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import testApp from './testApp';
import { prisma } from '../lib/prisma';
import { AccountStatus, Role } from '@prisma/client';
import { buildSchedule, monthlyDueDates, firstMonthlyDue } from '../services/finance/feeSchedule';
import { RECEIPT_DIR } from '../routes/fees';

// ── Pure schedule rules ─────────────────────────────────────────────────────

describe('FeeSchedule rules', () => {
  const plan = { monthlyFee: 2500, feeMonths: 3, feeDueDay: 5 };

  it('a student registered before the due day starts that month', () => {
    expect(firstMonthlyDue('2026-07-03', 5)).toEqual({ y: 2026, m: 7 });
    expect(monthlyDueDates('2026-07-03', 5, 3)).toEqual(['2026-07-05', '2026-08-05', '2026-09-05']);
  });

  it('a student registered on the due day starts that month', () => {
    expect(monthlyDueDates('2026-07-05', 5, 1)).toEqual(['2026-07-05']);
  });

  it('a student registered after the due day starts the next month', () => {
    expect(monthlyDueDates('2026-07-06', 5, 3)).toEqual(['2026-08-05', '2026-09-05', '2026-10-05']);
  });

  it('rolls over the year end', () => {
    expect(monthlyDueDates('2026-12-20', 10, 3)).toEqual(['2027-01-10', '2027-02-10', '2027-03-10']);
  });

  it('marks overdue, due and upcoming items and sums the summary', () => {
    const s = buildSchedule({
      plan, registered: '2026-07-01', today: '2026-08-10', payments: [],
      customFees: [{ id: 'reg', name: 'Registration fee', amount: 500, dueDays: 0, dueDate: null }],
    });
    expect(s.installments.map(i => [i.key, i.status])).toEqual([
      ['fee-reg', 'Overdue'], ['2026-07', 'Overdue'], ['2026-08', 'Overdue'], ['2026-09', 'Due'],
    ]);
    expect(s.summary).toMatchObject({ months: 3, items: 4, total: 8000, paid: 0, outstanding: 8000, overdueCount: 3, nextName: 'Registration fee' });
  });

  it('keeps the amount of a submitted payment even if the plan changes', () => {
    const s = buildSchedule({
      plan: { ...plan, monthlyFee: 3000 }, registered: '2026-07-01', today: '2026-07-01', customFees: [],
      payments: [{ id: 'FEE-1', month: '2026-07', programFeeId: null, feeName: null, amount: 2500, dueDate: '2026-07-05', status: 'Confirmed', submittedAt: '2026-07-02T00:00:00Z', rejectionReason: null }],
    });
    expect(s.installments[0]).toMatchObject({ amount: 2500, status: 'Confirmed', canPay: false });
    expect(s.installments[1]).toMatchObject({ amount: 3000, status: 'Due', canPay: true });
    expect(s.summary).toMatchObject({ paid: 2500, monthsPaid: 1 });
  });

  it('lets a rejected receipt be sent again', () => {
    const s = buildSchedule({
      plan, registered: '2026-07-01', today: '2026-07-01', customFees: [],
      payments: [{ id: 'FEE-2', month: '2026-07', programFeeId: null, feeName: null, amount: 2500, dueDate: '2026-07-05', status: 'Rejected', submittedAt: '2026-07-02T00:00:00Z', rejectionReason: 'Blurry' }],
    });
    expect(s.installments[0]).toMatchObject({ status: 'Rejected', canPay: true, rejectionReason: 'Blurry' });
  });
});

// ── API ─────────────────────────────────────────────────────────────────────

const PASSWORD = 'TestPass1!';
const HASH = bcrypt.hashSync(PASSWORD, 10);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function makeUser(role: Role, tag: string) {
  return prisma.user.create({
    data: {
      fullName: `Fee Test ${tag}`, email: `fee-test-${tag}@test.local`, passwordHash: HASH, role,
      status: AccountStatus.ACTIVE, emailVerified: true, phoneVerified: true, profileCompleted: true,
    },
  });
}
async function cookiesFor(email: string): Promise<string[]> {
  const res = await request(testApp).post('/api/auth/login').send({ identifier: email, password: PASSWORD });
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

describe('Student fees API', () => {
  const t = Date.now();
  let deptId: string; let programId: string;
  let foCookies: string[]; let aCookies: string[]; let bCookies: string[];
  let studentA: { id: string }; let studentB: { id: string };
  const userIds: string[] = [];

  beforeAll(async () => {
    const dept = await prisma.department.create({ data: { name: `Fee Dept ${t}`, code: `FEE-${t}` } });
    deptId = dept.id;
    const program = await prisma.program.create({ data: { name: `Fee Program ${t}`, code: `FP-${t}`, departmentId: deptId } });
    programId = program.id;

    const fo = await makeUser(Role.FINANCE_OFFICER, `fo-${t}`);
    const a = await makeUser(Role.STUDENT, `a-${t}`);
    const b = await makeUser(Role.STUDENT, `b-${t}`);
    userIds.push(fo.id, a.id, b.id);
    // A registered before the 5th, B after it
    studentA = await prisma.studentRecord.create({ data: { userId: a.id, studentId: `FA-${t}`, programId, departmentId: deptId, admittedAt: new Date('2026-07-02T09:00:00Z') } });
    studentB = await prisma.studentRecord.create({ data: { userId: b.id, studentId: `FB-${t}`, programId, departmentId: deptId, admittedAt: new Date('2026-07-20T09:00:00Z') } });

    foCookies = await cookiesFor(fo.email!);
    aCookies = await cookiesFor(a.email!);
    bCookies = await cookiesFor(b.email!);
  });

  afterAll(async () => {
    const pays = await prisma.feePayment.findMany({ where: { programId }, select: { receiptPath: true } });
    for (const p of pays) fs.rmSync(path.join(RECEIPT_DIR, p.receiptPath), { force: true });
    await prisma.feePayment.deleteMany({ where: { studentRecordId: { in: [studentA.id, studentB.id] } } });
    await prisma.studentRecord.deleteMany({ where: { id: { in: [studentA.id, studentB.id] } } });
    await prisma.programFee.deleteMany({ where: { programId } });
    await prisma.program.delete({ where: { id: programId } });
    await prisma.department.delete({ where: { id: deptId } });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it('rejects an invalid plan with 422', async () => {
    const res = await request(testApp).put(`/api/finance-officer/fees/fee-plans/${programId}`).set('Cookie', foCookies)
      .send({ monthlyFee: 2500, months: 3, dueDay: 31 });
    expect(res.status).toBe(422);
    const dup = await request(testApp).put(`/api/finance-officer/fees/fee-plans/${programId}`).set('Cookie', foCookies)
      .send({ monthlyFee: 2500, months: 3, dueDay: 5, customFees: [
        { name: 'Exam fee', amount: 100, dueType: 'days', dueDays: 0 },
        { name: 'exam FEE', amount: 100, dueType: 'days', dueDays: 0 },
      ] });
    expect(dup.status).toBe(422);
  });

  it('a plan change updates every student balance and fee status', async () => {
    const res = await request(testApp).put(`/api/finance-officer/fees/fee-plans/${programId}`).set('Cookie', foCookies)
      .send({ monthlyFee: 2500, months: 3, dueDay: 5, customFees: [{ name: 'Registration fee', amount: 500, dueType: 'days', dueDays: 0 }] });
    expect(res.status).toBe(200);
    expect(res.body.studentsUpdated).toBe(2);
    const a = await prisma.studentRecord.findUnique({ where: { id: studentA.id } });
    expect(a!.feeBalance).toBe(8000);
    expect(['Overdue', 'Pending']).toContain(a!.feeStatus);

    await request(testApp).put(`/api/finance-officer/fees/fee-plans/${programId}`).set('Cookie', foCookies)
      .send({ monthlyFee: 3000, months: 2, dueDay: 5, customFees: [] });
    const a2 = await prisma.studentRecord.findUnique({ where: { id: studentA.id } });
    expect(a2!.feeBalance).toBe(6000);
  });

  it('gives each student the correct first month', async () => {
    const a = await request(testApp).get('/api/student/fees').set('Cookie', aCookies);
    const b = await request(testApp).get('/api/student/fees').set('Cookie', bCookies);
    expect(a.body.installments.map((i: { key: string }) => i.key)).toEqual(['2026-07', '2026-08']);
    expect(b.body.installments.map((i: { key: string }) => i.key)).toEqual(['2026-08', '2026-09']);
  });

  it('takes the amount from the schedule, refuses a second receipt, and lets a rejected one be re-sent', async () => {
    const first = await request(testApp).post('/api/student/fees').set('Cookie', aCookies)
      .field('month', '2026-07').field('amount', '1').field('paymentMethod', 'Telebirr')
      .attach('receipt', PNG, { filename: 'r.png', contentType: 'image/png' });
    expect(first.status).toBe(201);
    const id = first.body.payment.id as string;
    expect(id).toMatch(/^FEE-\d{4,}$/);
    const row = await prisma.feePayment.findUnique({ where: { id } });
    expect(row!.amount).toBe(3000); // not the "1" the client sent

    const again = await request(testApp).post('/api/student/fees').set('Cookie', aCookies)
      .field('month', '2026-07').attach('receipt', PNG, { filename: 'r.png', contentType: 'image/png' });
    expect(again.status).toBe(409);

    const rej = await request(testApp).patch(`/api/finance-officer/fees/fee-payments/${id}/reject`).set('Cookie', foCookies)
      .send({ reason: 'Blurry photo' });
    expect(rej.status).toBe(200);
    expect(rej.body.payment.status).toBe('Rejected');

    const oldFile = path.join(RECEIPT_DIR, row!.receiptPath);
    expect(fs.existsSync(oldFile)).toBe(true);
    const resend = await request(testApp).post('/api/student/fees').set('Cookie', aCookies)
      .field('month', '2026-07').attach('receipt', PNG, { filename: 'r2.png', contentType: 'image/png' });
    expect(resend.status).toBe(201);
    expect(resend.body.payment.id).toBe(id);
    const after = await prisma.feePayment.findUnique({ where: { id } });
    expect(after!.status).toBe('Pending Verification');
    expect(after!.rejectionReason).toBeNull();
    expect(after!.receiptPath).not.toBe(row!.receiptPath);
    await new Promise(r => setTimeout(r, 100));
    expect(fs.existsSync(oldFile)).toBe(false);

    const ok = await request(testApp).patch(`/api/finance-officer/fees/fee-payments/${id}/approve`).set('Cookie', foCookies);
    expect(ok.body.payment.status).toBe('Confirmed');
    const a = await prisma.studentRecord.findUnique({ where: { id: studentA.id } });
    expect(a!.feeBalance).toBe(3000);
  });

  it('requires a receipt file', async () => {
    const res = await request(testApp).post('/api/student/fees').set('Cookie', aCookies).field('month', '2026-08');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/receipt/i);
  });

  it('a student cannot read another student\'s receipt', async () => {
    const pay = await prisma.feePayment.findFirst({ where: { studentRecordId: studentA.id } });
    const own = await request(testApp).get(`/api/student/fees/${pay!.id}/receipt`).set('Cookie', aCookies);
    expect(own.status).toBe(200);
    const other = await request(testApp).get(`/api/student/fees/${pay!.id}/receipt`).set('Cookie', bCookies);
    expect(other.status).toBe(403);
  });

  it('students cannot use the Finance Office endpoints', async () => {
    const res = await request(testApp).get('/api/finance-officer/fees/fee-plans').set('Cookie', aCookies);
    expect(res.status).toBe(403);
  });
});
