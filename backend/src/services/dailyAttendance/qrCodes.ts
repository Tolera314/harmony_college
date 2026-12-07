/** Generate / deactivate / show the campus check-in QR code. */
import { AttendanceCheckInResult, AttendanceQrStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { generateToken, hashToken, encryptToken, decryptToken } from './qrToken';
import { AttendanceError, getSettings } from './settings';
import { clock, localDate, localDayRange } from './time';
import { orgName, qrPrefix } from './config';

/** Lock the active row (if any) so concurrent generate/deactivate calls serialise. */
async function lockActive(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "attendance_qr_codes" WHERE "activeSlot" = 1 FOR UPDATE`;
  return rows[0]?.id ?? null;
}

/** Replace the active code (if any) with a new one, atomically. */
export async function generateCode(userId: string) {
  const token = generateToken();
  const now = clock.now();
  const created = await prisma.$transaction(async tx => {
    const activeId = await lockActive(tx);
    if (activeId) {
      await tx.attendanceQrCode.update({
        where: { id: activeId },
        data:  { status: AttendanceQrStatus.REPLACED, activeSlot: null, deactivatedById: userId, deactivatedAt: now },
      });
    }
    return tx.attendanceQrCode.create({
      data: { tokenHash: hashToken(token), token: encryptToken(token), status: AttendanceQrStatus.ACTIVE, activeSlot: 1, createdById: userId, createdAt: now },
      select: { id: true, createdAt: true, createdBy: { select: { fullName: true } } },
    });
  });
  return { id: created.id, token, createdAt: created.createdAt.toISOString(), createdBy: created.createdBy.fullName };
}

export async function deactivateCode(userId: string) {
  const now = clock.now();
  return prisma.$transaction(async tx => {
    const activeId = await lockActive(tx);
    if (!activeId) throw new AttendanceError(404, 'no_qr', 'There is no active QR code to deactivate.');
    await tx.attendanceQrCode.update({
      where: { id: activeId },
      data:  { status: AttendanceQrStatus.DEACTIVATED, activeSlot: null, deactivatedById: userId, deactivatedAt: now },
    });
    return { id: activeId, status: 'deactivated' as const };
  });
}

/** The active code with its token — for admins and instructors to display. */
export async function getActiveCode() {
  const row = await prisma.attendanceQrCode.findFirst({
    where:  { activeSlot: 1 },
    select: { id: true, token: true, createdAt: true, createdBy: { select: { fullName: true } } },
  });
  if (!row) return null;
  const token = decryptToken(row.token);
  if (!token) return null;
  return { id: row.id, token, createdAt: row.createdAt.toISOString(), createdBy: row.createdBy.fullName };
}

/** Everything the admin QR panel needs. Tokens appear only on the active code. */
export async function getAdminOverview() {
  const settings = await getSettings();
  const today = localDate(clock.now(), settings.timezone);
  const range = localDayRange(today, settings.timezone);

  const [active, history, accepted, rejected] = await Promise.all([
    getActiveCode(),
    prisma.attendanceQrCode.findMany({
      orderBy: { createdAt: 'desc' },
      take:    10,
      select: {
        id: true, status: true, createdAt: true, deactivatedAt: true,
        createdBy:     { select: { fullName: true } },
        deactivatedBy: { select: { fullName: true } },
        _count: { select: { checkIns: { where: { result: AttendanceCheckInResult.ACCEPTED } } } },
      },
    }),
    prisma.attendanceCheckIn.count({ where: { result: AttendanceCheckInResult.ACCEPTED, createdAt: range } }),
    prisma.attendanceCheckIn.count({ where: { result: AttendanceCheckInResult.REJECTED, createdAt: range } }),
  ]);

  return {
    orgName: orgName(),
    prefix:  qrPrefix(),
    settings,
    active,
    history: history.map(h => ({
      id:            h.id,
      status:        h.status.toLowerCase(),
      createdAt:     h.createdAt.toISOString(),
      createdBy:     h.createdBy.fullName,
      deactivatedAt: h.deactivatedAt?.toISOString() ?? null,
      deactivatedBy: h.deactivatedBy?.fullName ?? null,
      acceptedCheckIns: h._count.checkIns,
    })),
    today: { date: today, accepted, rejected },
  };
}
