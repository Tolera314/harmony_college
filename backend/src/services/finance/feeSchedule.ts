/**
 * FeeSchedule — works out a student's fee schedule from
 *   (a) their program's fee plan (monthly fee, number of months, due day, one-off fees), and
 *   (b) the student's registration date.
 * Nothing about due dates or balances is typed by hand; the schedule is recomputed on demand,
 * so a plan change reaches every student of the program at once.
 *
 * Dates are plain "YYYY-MM-DD" strings in Ethiopian local time (Africa/Addis_Ababa).
 * The monthly rule is mirrored in the frontend (previewDueDates) — keep them in step.
 */

import { prisma } from '../../lib/prisma';

export const FEE_TZ = 'Africa/Addis_Ababa';

export type FeePaymentStatus = 'Pending Verification' | 'Confirmed' | 'Rejected';
export type InstallmentStatus = FeePaymentStatus | 'Overdue' | 'Due' | 'Upcoming';

export interface PlanInput {
  monthlyFee: number | null;
  feeMonths: number;
  feeDueDay: number;
}
export interface CustomFeeInput {
  id: string;
  name: string;
  amount: number;
  dueDays: number | null;
  dueDate: string | null; // YYYY-MM-DD
}
export interface PaymentInput {
  id: string;
  month: string | null;
  programFeeId: string | null;
  feeName: string | null;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  status: FeePaymentStatus;
  submittedAt: string; // ISO
  rejectionReason: string | null;
}

export interface Installment {
  kind: 'monthly' | 'custom';
  key: string;              // "2026-07" | "fee-{id}"
  number: number | null;    // 1-based for monthly
  month: string | null;
  feeId: string | null;
  name: string;
  dueDate: string;
  amount: number;
  status: InstallmentStatus;
  paymentId: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
  canPay: boolean;
}

export interface ScheduleSummary {
  months: number;
  monthsPaid: number;
  items: number;
  itemsPaid: number;
  total: number;
  paid: number;
  pending: number;
  outstanding: number;
  overdueCount: number;
  nextDueDate: string | null;
  nextAmount: number | null;
  nextName: string | null;
}

export interface Schedule {
  plan: (PlanInput & { customFees: CustomFeeInput[] }) | null;
  installments: Installment[];
  summary: ScheduleSummary;
}

// ── Date helpers (pure) ─────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

/** A Date as YYYY-MM-DD in Ethiopian local time. */
export function localDate(d: Date = new Date()): string {
  return d.toLocaleDateString('en-CA', { timeZone: FEE_TZ });
}

/** A @db.Date column (stored at UTC midnight) as YYYY-MM-DD. */
export const dbDate = (d: Date) => d.toISOString().slice(0, 10);
/** YYYY-MM-DD → Date at UTC midnight, for @db.Date columns. */
export const toDbDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

export function addDays(iso: string, days: number): string {
  const d = toDbDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return dbDate(d);
}

/** First due date: the registration month on dueDay, or the next month when that day has passed. */
export function firstMonthlyDue(registered: string, dueDay: number): { y: number; m: number } {
  let y = Number(registered.slice(0, 4));
  let m = Number(registered.slice(5, 7));
  const candidate = `${y}-${pad(m)}-${pad(dueDay)}`;
  if (candidate < registered) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return { y, m };
}

/** The monthly due dates for a plan, e.g. ["2026-07-05", "2026-08-05", …]. dueDay ≤ 28, so no overflow. */
export function monthlyDueDates(registered: string, dueDay: number, months: number): string[] {
  const { y, m } = firstMonthlyDue(registered, dueDay);
  const out: string[] = [];
  for (let i = 0; i < months; i++) {
    const total = (m - 1) + i;
    out.push(`${y + Math.floor(total / 12)}-${pad((total % 12) + 1)}-${pad(dueDay)}`);
  }
  return out;
}

export function customDueDate(fee: Pick<CustomFeeInput, 'dueDays' | 'dueDate'>, registered: string): string {
  return fee.dueDate ?? addDays(registered, fee.dueDays ?? 0);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

// ── Schedule engine (pure) ──────────────────────────────────────────────────

export function buildSchedule(input: {
  plan: PlanInput | null;
  customFees: CustomFeeInput[];
  registered: string;
  today: string;
  payments: PaymentInput[];
}): Schedule {
  const { plan, customFees, registered, today, payments } = input;
  const byMonth = new Map(payments.filter(p => p.month).map(p => [p.month!, p]));
  const byFee = new Map(payments.filter(p => p.programFeeId).map(p => [p.programFeeId!, p]));
  const used = new Set<string>();

  const items: Installment[] = [];
  const fromPayment = (base: Omit<Installment, 'amount' | 'status' | 'paymentId' | 'submittedAt' | 'rejectionReason' | 'canPay'>, planAmount: number, p?: PaymentInput): Installment => {
    if (p) used.add(p.id);
    const live = p && p.status !== 'Rejected';
    return {
      ...base,
      // A submitted (pending/confirmed) payment keeps the amount and due date it was sent with.
      dueDate: live ? p!.dueDate : base.dueDate,
      amount: live ? p!.amount : planAmount,
      status: p ? p.status : 'Upcoming',
      paymentId: p?.id ?? null,
      submittedAt: p?.submittedAt ?? null,
      rejectionReason: p?.status === 'Rejected' ? p.rejectionReason : null,
      canPay: !p || p.status === 'Rejected',
    };
  };

  if (plan && plan.monthlyFee && plan.monthlyFee > 0 && plan.feeMonths > 0) {
    monthlyDueDates(registered, plan.feeDueDay, plan.feeMonths).forEach((due, i) => {
      const month = due.slice(0, 7);
      items.push(fromPayment(
        { kind: 'monthly', key: month, number: i + 1, month, feeId: null, name: monthLabel(month), dueDate: due },
        plan.monthlyFee!, byMonth.get(month),
      ));
    });
  }
  for (const fee of customFees) {
    items.push(fromPayment(
      { kind: 'custom', key: `fee-${fee.id}`, number: null, month: null, feeId: fee.id, name: fee.name, dueDate: customDueDate(fee, registered) },
      fee.amount, byFee.get(fee.id),
    ));
  }
  // Receipts already sent for items no longer in the plan stay visible (they are real money).
  for (const p of payments) {
    if (used.has(p.id) || p.status === 'Rejected') continue;
    items.push({
      kind: p.month ? 'monthly' : 'custom',
      key: p.month ?? `fee-${p.programFeeId ?? p.id}`,
      number: null, month: p.month, feeId: p.programFeeId,
      name: p.month ? monthLabel(p.month) : (p.feeName ?? 'Fee'),
      dueDate: p.dueDate, amount: p.amount, status: p.status, paymentId: p.id,
      submittedAt: p.submittedAt, rejectionReason: null, canPay: false,
    });
  }

  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (a.kind === b.kind ? 0 : a.kind === 'custom' ? -1 : 1));

  let dueAssigned = false;
  for (const it of items) {
    if (it.paymentId) continue;
    if (it.dueDate < today) it.status = 'Overdue';
    else if (!dueAssigned) { it.status = 'Due'; dueAssigned = true; }
    else it.status = 'Upcoming';
  }

  const monthly = items.filter(i => i.kind === 'monthly');
  const confirmed = items.filter(i => i.status === 'Confirmed');
  const total = items.reduce((s, i) => s + i.amount, 0);
  const paid = confirmed.reduce((s, i) => s + i.amount, 0);
  const next = items.find(i => i.canPay) ?? null;

  return {
    plan: plan ? { ...plan, customFees } : null,
    installments: items,
    summary: {
      months: monthly.length,
      monthsPaid: monthly.filter(i => i.status === 'Confirmed').length,
      items: items.length,
      itemsPaid: confirmed.length,
      total,
      paid,
      pending: items.filter(i => i.status === 'Pending Verification').reduce((s, i) => s + i.amount, 0),
      outstanding: total - paid,
      overdueCount: items.filter(i => i.status === 'Overdue').length,
      nextDueDate: next?.dueDate ?? null,
      nextAmount: next?.amount ?? null,
      nextName: next?.name ?? null,
    },
  };
}

export function feeStatusOf(s: ScheduleSummary): 'Paid' | 'Overdue' | 'Partial' | 'Pending' {
  if (s.items > 0 && s.outstanding === 0) return 'Paid';
  if (s.overdueCount > 0) return 'Overdue';
  if (s.paid > 0) return 'Partial';
  return 'Pending';
}

// ── Database layer ──────────────────────────────────────────────────────────

type ProgramWithFees = {
  id: string; monthlyFee: number | null; feeMonths: number; feeDueDay: number;
  programFees: { id: string; name: string; amount: number; dueDays: number | null; dueDate: Date | null; sortOrder: number }[];
};
type PaymentRow = {
  id: string; month: string | null; programFeeId: string | null; feeName: string | null; amount: number;
  dueDate: Date; status: string; submittedAt: Date; rejectionReason: string | null;
};

export const hasPlan = (p: Pick<ProgramWithFees, 'monthlyFee' | 'programFees'>) =>
  (p.monthlyFee ?? 0) > 0 || p.programFees.length > 0;

export function toPlanInputs(program: ProgramWithFees | null) {
  if (!program || !hasPlan(program)) return { plan: null, customFees: [] as CustomFeeInput[] };
  return {
    plan: { monthlyFee: program.monthlyFee, feeMonths: program.feeMonths, feeDueDay: program.feeDueDay },
    customFees: [...program.programFees]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(f => ({ id: f.id, name: f.name, amount: f.amount, dueDays: f.dueDays, dueDate: f.dueDate ? dbDate(f.dueDate) : null })),
  };
}

export function toPaymentInput(p: PaymentRow): PaymentInput {
  return {
    id: p.id, month: p.month, programFeeId: p.programFeeId, feeName: p.feeName, amount: p.amount,
    dueDate: dbDate(p.dueDate), status: p.status as FeePaymentStatus,
    submittedAt: p.submittedAt.toISOString(), rejectionReason: p.rejectionReason,
  };
}

export const PROGRAM_FEE_SELECT = {
  id: true, monthlyFee: true, feeMonths: true, feeDueDay: true,
  programFees: { select: { id: true, name: true, amount: true, dueDays: true, dueDate: true, sortOrder: true } },
} as const;

/** Schedule for one student record. */
export async function scheduleForStudent(studentRecordId: string, today = localDate()) {
  const student = await prisma.studentRecord.findUnique({
    where: { id: studentRecordId },
    select: {
      id: true, admittedAt: true, programId: true,
      program: { select: PROGRAM_FEE_SELECT },
      feePayments: true,
    },
  });
  if (!student) return null;
  const { plan, customFees } = toPlanInputs(student.program);
  return buildSchedule({
    plan, customFees,
    registered: localDate(student.admittedAt),
    today,
    payments: student.feePayments.map(toPaymentInput),
  });
}

/** Store the cached balance and fee status on the student record. */
export async function syncStudent(studentRecordId: string) {
  const schedule = await scheduleForStudent(studentRecordId);
  if (!schedule) return null;
  await prisma.studentRecord.update({
    where: { id: studentRecordId },
    data: { feeBalance: schedule.summary.outstanding, feeStatus: feeStatusOf(schedule.summary) },
  });
  return schedule;
}

/** Re-sync every student of a program (after its plan changes). */
export async function syncProgram(programId: string) {
  const students = await prisma.studentRecord.findMany({ where: { programId }, select: { id: true } });
  for (const s of students) await syncStudent(s.id);
  return students.length;
}
