/**
 * Daily QR + GPS attendance — config + typed API client.
 *
 * Unlike the dashboard clients this one never redirects to /signin on its own:
 * a network error or 5xx is returned to the caller (the check-in hook retries),
 * and a 401 first tries a silent token refresh.
 */

import { tryRefreshSession } from './sessionRefresh';

// ── Configuration (no hard-coded branding) ───────────────────────────────────

export const ORG_NAME  = process.env.NEXT_PUBLIC_ORG_NAME || 'Harmony College';
/** Must equal ATTENDANCE_QR_PREFIX on the backend. */
export const QR_PREFIX = process.env.NEXT_PUBLIC_ATTENDANCE_QR_PREFIX || 'HCATT1.';

/** The link a QR image encodes; a phone's own camera app opens the check-in page. */
export const checkInLink = (token: string, origin = typeof window !== 'undefined' ? window.location.origin : '') =>
  `${origin}/attend?code=${token}`;

/** Quick client-side filter before we bother the server. */
export const looksLikeOurCode = (text: string) => text.includes(QR_PREFIX);

/** Window event fired after a successful check-in so open matrices refresh. */
export const CHECKED_IN_EVENT = 'attendance:checked-in';
/** Window event fired after closed days change. */
export const CLOSED_DAYS_CHANGED_EVENT = 'attendance:closed-days-changed';

// ── Types ─────────────────────────────────────────────────────────────────────

export type DayStatus = 'present' | 'late' | 'absent';
export type ClosedReason = 'not_configured' | 'no_qr' | 'class_closed' | 'outside_hours' | null;

export interface DayRecord {
  status:      DayStatus;
  method:      'qr' | 'manual';
  checkedInAt: string | null;
  markedBy:    string | null;
  updatedAt:   string;
}

export interface AttendanceSettings {
  latitude: number | null; longitude: number | null;
  radiusM: number; maxAccuracyM: number; maxLocationAgeS: number;
  timezone: string; checkInOpens: string; checkInCloses: string; lateAfter: string | null;
  checkInDays: number[]; configured: boolean; hours: string;
  updatedAt: string; updatedBy: string | null;
}

export interface ActiveCode { id: string; token: string; createdAt: string; createdBy: string }

export interface QrHistoryItem {
  id: string; status: 'active' | 'replaced' | 'deactivated';
  createdAt: string; createdBy: string; deactivatedAt: string | null; deactivatedBy: string | null;
  acceptedCheckIns: number;
}

export interface AdminQrOverview {
  orgName: string; prefix: string;
  settings: AttendanceSettings;
  active: ActiveCode | null;
  history: QrHistoryItem[];
  today: { date: string; accepted: number; rejected: number };
}

export interface CheckInLogRow {
  id: string; createdAt: string; result: 'accepted' | 'rejected'; reason: string | null; message: string | null;
  studentId: string | null; studentNumber: string | null; name: string;
  latitude: number | null; longitude: number | null; accuracyM: number | null; distanceM: number | null;
  locationAt: string | null; qrCodeId: string | null; ip: string | null;
}

export interface TodayStatus {
  date: string; linked: boolean; record: DayRecord | null;
  open: boolean; closedReason: ClosedReason; closedNote: string | null; hours: string; timezone: string; orgName: string;
  maxAccuracyM: number; maxLocationAgeS: number;
}

export interface CheckInPayload {
  qr: string; latitude: number; longitude: number; accuracy: number; locationTimestamp: number;
}

export interface CheckInResult { record: DayRecord & { id: string; date: string }; distanceM: number }

export interface Totals { classDays: number; present: number; late: number; absent: number; rate: number | null }

export interface MatrixStudent {
  id: string; studentNumber: string; name: string; status: string; regDate: string;
  records: Record<string, DayRecord>; totals: Totals;
  /** Days with no class for this student: date → reason */
  closedDays: Record<string, string | null>;
}

export interface MatrixResponse {
  year: number; today: string; timezone: string; trackingFrom: string | null;
  classDays: number[]; hours: { opens: string; closes: string; lateAfter: string | null; text: string };
  canMark: boolean; linked: boolean; students: MatrixStudent[];
}

export interface ClosedDay {
  id: string; date: string; reason: string | null;
  departmentId: string | null; departmentName: string | null;
  createdBy: string; createdAt: string; canDelete: boolean;
}

export interface ClosedDaysResponse {
  year: number; canChooseDepartment: boolean;
  ownDepartment: { id: string; name: string } | null;
  departments: { id: string; name: string }[];
  closedDays: ClosedDay[];
}

export interface MarkResponse { studentId: string; date: string; record: DayRecord | null; totals: Totals; attendance: number | null }

/** Thrown for any non-2xx answer. status 0 = no network. */
export class AttendanceApiError extends Error {
  constructor(message: string, public status: number, public reason: string | null) {
    super(message);
    this.name = 'AttendanceApiError';
  }
}

// ── Fetch ─────────────────────────────────────────────────────────────────────


export async function attendanceFetch<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs, ...rest } = init;
  const run = async () => {
    const ctrl = new AbortController();
    const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetch(path, {
        ...rest, credentials: 'include', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', ...rest.headers },
      });
    } catch {
      throw new AttendanceApiError(
        ctrl.signal.aborted ? 'The server took too long to answer.' : 'No connection to the server.', 0, 'network');
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let res = await run();
  if (res.status === 401 && await tryRefreshSession()) res = await run();

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data as { error?: string; reason?: string };
    throw new AttendanceApiError(d.error ?? `Request failed (${res.status}).`, res.status, d.reason ?? null);
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const dailyAttendanceApi = {
  // admin
  overview:     () => attendanceFetch<AdminQrOverview>('/api/attendance-qr'),
  generate:     () => attendanceFetch<ActiveCode>('/api/attendance-qr', { method: 'POST' }),
  deactivate:   () => attendanceFetch<{ id: string }>('/api/attendance-qr/deactivate', { method: 'POST' }),
  saveSettings: (s: Partial<AttendanceSettings>) =>
    attendanceFetch<AttendanceSettings>('/api/attendance-settings', { method: 'PUT', body: JSON.stringify(s) }),
  checkIns: (q: { date?: string; result?: string; studentId?: string }) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
    return attendanceFetch<{ checkIns: CheckInLogRow[] }>(`/api/attendance-check-ins?${p}`);
  },
  // staff
  activeCode: () => attendanceFetch<{ orgName: string; prefix: string; active: ActiveCode | null; hours: string; configured: boolean }>('/api/attendance-qr/active'),
  mark: (studentId: string, date: string, status: DayStatus | 'clear') =>
    attendanceFetch<MarkResponse>('/api/attendance/matrix/mark', json({ studentId, date, status })),
  // student
  today:   () => attendanceFetch<TodayStatus>('/api/student/attendance/today'),
  checkIn: (p: CheckInPayload, timeoutMs = 12_000) =>
    attendanceFetch<CheckInResult>('/api/student/attendance/check-in', { ...json(p), timeoutMs }),
  // closed days (admin + HOD)
  closedDays: (year: number) => attendanceFetch<ClosedDaysResponse>(`/api/attendance/closed-days?year=${year}`),
  addClosedDays: (b: { from: string; to?: string; reason?: string; departmentId?: string | null }) =>
    attendanceFetch<{ created: number; skipped: number }>('/api/attendance/closed-days', json(b)),
  removeClosedDay: (id: string) => attendanceFetch<{ id: string }>(`/api/attendance/closed-days/${id}`, { method: 'DELETE' }),
  // everyone
  matrix: (year: number) => attendanceFetch<MatrixResponse>(`/api/attendance/matrix?year=${year}`),
};

/** Human labels for reason codes (audit log + UI). */
export const REASON_LABEL: Record<string, string> = {
  not_linked: 'No student record', not_eligible: 'Not eligible',
  qr_invalid: 'Unknown code', qr_replaced: 'Old code', qr_inactive: 'Code switched off',
  not_configured: 'Not set up', outside_hours: 'Outside hours',
  location_missing: 'No location', location_suspicious: 'Suspicious location', location_inaccurate: 'GPS too inaccurate',
  location_stale: 'Old location', out_of_range: 'Too far away', already_checked_in: 'Already checked in',
  rate_limited: 'Too many tries', class_closed: 'No class today',
};

export const CLOSED_REASON_TEXT: Record<Exclude<ClosedReason, null>, string> = {
  not_configured: 'Check-in is not set up yet — the campus location is missing.',
  no_qr: 'Check-in is switched off right now. There is no active QR code.',
  outside_hours: 'Check-in is closed right now.',
  class_closed: 'There is no class today, so check-in is closed. You will not be marked absent.',
};
