/** Attendance settings (single row, id = 1) + shared helpers. */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { defaultClassDays, defaultTimezone } from './config';
import { hoursText, isHHMM, isValidTimeZone } from './time';

/** Error with an HTTP status and a machine-readable reason code. */
export class AttendanceError extends Error {
  constructor(public status: number, public reason: string, message: string) {
    super(message);
    this.name = 'AttendanceError';
  }
}

export interface AttendanceSettingsView {
  latitude:        number | null;
  longitude:       number | null;
  radiusM:         number;
  maxAccuracyM:    number;
  maxLocationAgeS: number;
  timezone:        string;
  checkInOpens:    string;
  checkInCloses:   string;
  lateAfter:       string | null;
  checkInDays:     number[];
  configured:      boolean;
  hours:           string;
  updatedAt:       string;
  updatedBy:       string | null;
}

const num = (d: Prisma.Decimal | null): number | null => (d === null ? null : Number(d));

export async function getSettingsRow() {
  const row = await prisma.attendanceSettings.findUnique({ where: { id: 1 } });
  if (row) return row;
  // The migration creates the row; this only runs on a database that skipped it.
  return prisma.attendanceSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, timezone: defaultTimezone(), checkInDays: defaultClassDays() },
  });
}

export function toView(row: Awaited<ReturnType<typeof getSettingsRow>>, updatedByName: string | null = null): AttendanceSettingsView {
  const days = (Array.isArray(row.checkInDays) ? row.checkInDays : []).map(Number).filter(d => d >= 1 && d <= 7);
  const latitude = num(row.latitude), longitude = num(row.longitude);
  return {
    latitude, longitude,
    radiusM:         row.radiusM,
    maxAccuracyM:    row.maxAccuracyM,
    maxLocationAgeS: row.maxLocationAgeS,
    timezone:        row.timezone,
    checkInOpens:    row.checkInOpens,
    checkInCloses:   row.checkInCloses,
    lateAfter:       row.lateAfter,
    checkInDays:     days,
    configured:      latitude !== null && longitude !== null,
    hours:           hoursText(days, row.checkInOpens, row.checkInCloses),
    updatedAt:       row.updatedAt.toISOString(),
    updatedBy:       updatedByName,
  };
}

export async function getSettings(): Promise<AttendanceSettingsView> {
  const row = await getSettingsRow();
  const by = row.updatedBy
    ? await prisma.user.findUnique({ where: { id: row.updatedBy }, select: { fullName: true } })
    : null;
  return toView(row, by?.fullName ?? null);
}

export const settingsSchema = z.object({
  latitude:        z.number().min(-90).max(90),
  longitude:       z.number().min(-180).max(180),
  radiusM:         z.number().int().min(20).max(5000),
  maxAccuracyM:    z.number().int().min(5).max(500),
  maxLocationAgeS: z.number().int().min(10).max(600),
  timezone:        z.string().refine(isValidTimeZone, 'Unknown time zone.'),
  checkInOpens:    z.string().refine(isHHMM, 'Use HH:MM (24-hour).'),
  checkInCloses:   z.string().refine(isHHMM, 'Use HH:MM (24-hour).'),
  lateAfter:       z.string().refine(isHHMM, 'Use HH:MM (24-hour).').nullable().optional(),
  checkInDays:     z.array(z.number().int().min(1).max(7)).min(1, 'Choose at least one check-in day.'),
})
  .refine(s => !(s.latitude === 0 && s.longitude === 0), { message: '0, 0 is not a real location — set the campus coordinates.', path: ['latitude'] })
  .refine(s => s.checkInOpens < s.checkInCloses, { message: 'Opening time must be before closing time.', path: ['checkInCloses'] });

export async function updateSettings(input: unknown, userId: string): Promise<AttendanceSettingsView> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AttendanceError(400, 'validation', `${issue?.path.join('.') || 'settings'}: ${issue?.message ?? 'Invalid value.'}`);
  }
  const s = parsed.data;
  await getSettingsRow();
  await prisma.attendanceSettings.update({
    where: { id: 1 },
    data: {
      latitude:        new Prisma.Decimal(s.latitude.toFixed(7)),
      longitude:       new Prisma.Decimal(s.longitude.toFixed(7)),
      radiusM:         s.radiusM,
      maxAccuracyM:    s.maxAccuracyM,
      maxLocationAgeS: s.maxLocationAgeS,
      timezone:        s.timezone,
      checkInOpens:    s.checkInOpens,
      checkInCloses:   s.checkInCloses,
      lateAfter:       s.lateAfter ?? null,
      checkInDays:     [...new Set(s.checkInDays)].sort(),
      updatedBy:       userId,
    },
  });
  return getSettings();
}

/** Great-circle distance in metres. */
export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** "850 m" / "1.1 km" */
export const formatDistance = (m: number): string =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
