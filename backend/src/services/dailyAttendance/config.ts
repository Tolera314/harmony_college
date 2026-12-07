/**
 * Daily QR + GPS attendance — organisation configuration.
 * Everything brand- or site-specific comes from the environment; nothing here
 * is hard-coded to one organisation beyond fallbacks for local development.
 */
import { StudentStatus } from '@prisma/client';

const list = (v: string | undefined) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);

/** Organisation name used in messages, the poster and the check-in page. */
export const orgName = (): string => process.env.ORG_NAME?.trim() || 'Harmony College';

/**
 * Prefix of every check-in token. Must match NEXT_PUBLIC_ATTENDANCE_QR_PREFIX
 * on the frontend. Pick a different one per project so codes never cross over.
 */
export const qrPrefix = (): string => process.env.ATTENDANCE_QR_PREFIX?.trim() || 'HCATT1.';

/** Time zone used when the settings row has to be created. */
export const defaultTimezone = (): string => process.env.ATTENDANCE_DEFAULT_TIMEZONE?.trim() || 'Africa/Addis_Ababa';

/** ISO weekdays (1 = Mon … 7 = Sun) used when the settings row has to be created. */
export function defaultClassDays(): number[] {
  const days = list(process.env.ATTENDANCE_DEFAULT_CLASS_DAYS).map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= 7);
  return days.length ? [...new Set(days)].sort() : [1, 2, 3, 4, 5, 6];
}

/** Student statuses allowed to check in (comma-separated StudentStatus values). */
export function eligibleStatuses(): StudentStatus[] {
  const valid = new Set(Object.values(StudentStatus) as string[]);
  const configured = list(process.env.ATTENDANCE_ELIGIBLE_STATUSES).map(s => s.toUpperCase()).filter(s => valid.has(s));
  return (configured.length ? configured : [StudentStatus.ACTIVE]) as StudentStatus[];
}

/** Longest token accepted from a scan (prefix + 43 chars of base64url fits easily). */
export const MAX_TOKEN_LENGTH = 120;
/** A reading may be at most this far in the future (phone clock skew). */
export const MAX_FUTURE_SKEW_MS = 30_000;
/** Impossible-travel window and speed limit (≈180 km/h). */
export const TRAVEL_WINDOW_MS = 30 * 60_000;
export const MAX_TRAVEL_SPEED_MPS = 50;
export const TRAVEL_SLACK_M = 100;
