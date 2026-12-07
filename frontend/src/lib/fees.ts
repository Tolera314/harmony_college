/**
 * Student fees — shared types, API calls and formatting helpers.
 * previewDueDates() follows the same rule as the server's FeeSchedule (backend/src/services/finance/feeSchedule.ts).
 */

export type FeePaymentStatus = 'Pending Verification' | 'Confirmed' | 'Rejected';
export type InstallmentStatus = FeePaymentStatus | 'Overdue' | 'Due' | 'Upcoming';

export interface CustomFee {
  id?: string;
  name: string;
  amount: number;
  dueType: 'days' | 'date';
  dueDays: number | null;
  dueDate: string | null; // YYYY-MM-DD
}

export interface FeePlan {
  programId: string;
  name: string;
  code: string;
  department: string | null;
  monthlyFee: number | null;
  months: number;
  dueDay: number;
  customFees: CustomFee[];
  hasPlan: boolean;
  students: number;
}

export interface Installment {
  kind: 'monthly' | 'custom';
  key: string;
  number: number | null;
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

export interface FeeSummary {
  months: number; monthsPaid: number; items: number; itemsPaid: number;
  total: number; paid: number; pending: number; outstanding: number; overdueCount: number;
  nextDueDate: string | null; nextAmount: number | null; nextName: string | null;
}

export interface FeePaymentRow {
  id: string;
  month: string | null;
  feeName: string | null;
  label: string;
  dueDate: string;
  amount: number;
  status: FeePaymentStatus;
  paymentMethod: string | null;
  reference: string | null;
  note: string | null;
  rejectionReason: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy?: string | null;
  late?: boolean;
  receiptMime: string | null;
  receiptName: string | null;
  program?: { id: string; name: string } | null;
  student?: { id: string; studentId: string; name: string; phone: string | null };
}

export interface FeeStudentRow {
  id: string; studentId: string; name: string; phone: string | null;
  program: { id: string; name: string }; registered: string;
  feeStatus: 'Paid' | 'Overdue' | 'Partial' | 'Pending';
  installments: Installment[]; summary: FeeSummary;
}

export interface StudentFeesResponse {
  studentId: string;
  name: string | null;
  program: { id: string; name: string };
  plan: { monthlyFee: number | null; feeMonths: number; feeDueDay: number; customFees: { id: string; name: string; amount: number; dueDays: number | null; dueDate: string | null }[] } | null;
  installments: Installment[];
  summary: FeeSummary | null;
  payments: FeePaymentRow[];
}

// ── API ─────────────────────────────────────────────────────────────────────

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: isForm ? init?.headers : { 'Content-Type': 'application/json', ...init?.headers },
  });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed: ${res.status}`);
  return body as T;
}
const qs = (p: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : '';
};

const FO = '/api/finance-officer/fees';
export const foFeesApi = {
  plans: () => call<{ plans: FeePlan[] }>(`${FO}/fee-plans`).then(r => r.plans),
  savePlan: (programId: string, body: { monthlyFee: number | null; months: number; dueDay: number; customFees: CustomFee[] }) =>
    call<{ ok: true; studentsUpdated: number }>(`${FO}/fee-plans/${encodeURIComponent(programId)}`, { method: 'PUT', body: JSON.stringify(body) }),
  payments: (p: { programId?: string; status?: string } = {}) =>
    call<{ payments: FeePaymentRow[] }>(`${FO}/fee-payments${qs(p)}`).then(r => r.payments),
  students: (programId?: string) =>
    call<{ students: FeeStudentRow[] }>(`${FO}/fee-students${qs({ programId })}`).then(r => r.students),
  review: (id: string, action: 'approve' | 'reject' | 'restore', reason?: string) =>
    call<{ payment: FeePaymentRow }>(`${FO}/fee-payments/${encodeURIComponent(id)}/${action}`, {
      method: 'PATCH', body: JSON.stringify(action === 'reject' ? { reason } : {}),
    }).then(r => r.payment),
  receiptUrl: (id: string) => `${FO}/fee-payments/${encodeURIComponent(id)}/receipt`,
};

export const studentFeesApi = {
  get: () => call<StudentFeesResponse>('/api/student/fees'),
  submit: (form: FormData) => call<{ payment: { id: string; status: string; label: string; amount: number } }>('/api/student/fees', { method: 'POST', body: form }),
  receiptUrl: (id: string) => `/api/student/fees/${encodeURIComponent(id)}/receipt`,
};

/** Fetches a private receipt with the login cookie and returns an object URL (revoke it when done). */
export async function fetchReceiptBlob(url: string): Promise<{ url: string; type: string }> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? 'Could not load the receipt.');
  }
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), type: blob.type };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map(m => m.slice(0, 3));
const pad = (n: number) => String(n).padStart(2, '0');

/** 2500 → "2,500 ETB" */
export const birr = (n: number | null | undefined) => `${Math.round(n ?? 0).toLocaleString('en-US')} ETB`;
/** "2026-07" → "July 2026" */
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** "2026-07-05" → "5 Jul 2026" */
export const dateLabel = (d: string | null | undefined) => {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return `${day} ${SHORT[m - 1]} ${y}`;
};
export const itemLabel = (i: { month: string | null; name?: string; feeName?: string | null; label?: string }) =>
  i.month ? monthLabel(i.month) : (i.name ?? i.feeName ?? i.label ?? 'Fee');
/** 5 → "5th" */
export function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
}
export function customDueLabel(f: Pick<CustomFee, 'dueType' | 'dueDays' | 'dueDate'>) {
  if (f.dueType === 'date') return f.dueDate ? `On ${dateLabel(f.dueDate)}` : 'On a set date';
  const d = f.dueDays ?? 0;
  return d === 0 ? 'At registration' : `${d} day${d === 1 ? '' : 's'} after registration`;
}

/** Today as YYYY-MM-DD in Ethiopian local time (same clock as the server). */
export const todayLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });

/** Due dates a student registering on `from` gets. Same rule as the server. */
export function previewDueDates(dueDay: number, months: number, from: string = todayLocal()): string[] {
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  if (`${y}-${pad(m)}-${pad(dueDay)}` < from) { m += 1; if (m > 12) { m = 1; y += 1; } }
  const out: string[] = [];
  for (let i = 0; i < months; i++) {
    const t = (m - 1) + i;
    out.push(`${y + Math.floor(t / 12)}-${pad((t % 12) + 1)}-${pad(dueDay)}`);
  }
  return out;
}

/** Pill classes per installment / payment status. */
export const installmentTone: Record<InstallmentStatus, string> = {
  'Confirmed':            'bg-emerald-500/10 text-(--status-success) border-emerald-500/30',
  'Pending Verification': 'bg-sky-500/10 text-sky-400 border-sky-500/30',
  'Rejected':             'bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)',
  'Overdue':              'bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)',
  'Due':                  'bg-amber-500/10 text-(--status-warning) border-amber-500/30',
  'Upcoming':             'bg-(--hover-overlay) text-(--text-muted) border-(--border-default)',
};
export const statusText = (s: InstallmentStatus) => (s === 'Pending Verification' ? 'Being checked' : s);
