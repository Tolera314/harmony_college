/**
 * Closed days — days with no class (holidays, closures).
 *
 * A closure has no department (the whole college) or one department, which
 * also covers that department's sub-departments. On a closed day with no
 * record a student is not absent and the day is not counted, so 100 % stays
 * reachable. Check-in is refused that day ("no class today").
 *
 * Who manages them: admins (any department or the whole college) and heads of
 * department (their own department only).
 */
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AttendanceError } from './settings';
import { addDays, dateKey, dateOnly, isDateString } from './time';
import type { ScopeUser } from './matrix';

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.SUPER_ADMIN];
const MAX_RANGE_DAYS = 366;

export type ClosureManager =
  | { kind: 'admin' }
  | { kind: 'hod'; departmentId: string; departmentName: string };

/** Admin first, then head of department (active role decides first). */
export async function resolveClosureManager(user: ScopeUser): Promise<ClosureManager> {
  const ordered = [user.role, ...user.roles.filter(r => r !== user.role)];
  for (const role of ordered) {
    if (ADMIN_ROLES.includes(role)) return { kind: 'admin' };
    if (role === Role.DEPARTMENT_HEAD) {
      const hod = await prisma.departmentHeadRecord.findFirst({
        where: { userId: user.userId, isActive: true },
        select: { departmentId: true, department: { select: { name: true } } },
      });
      if (hod) return { kind: 'hod', departmentId: hod.departmentId, departmentName: hod.department.name };
    }
  }
  throw new AttendanceError(403, 'forbidden', 'Only administrators and heads of department can set closed days.');
}

/** Department ids whose closures apply to a student: own department + its parent. */
export const closureDepartments = (dept: { id: string; parentId: string | null }) =>
  [dept.id, dept.parentId].filter((x): x is string => !!x);

/** date → reason for the closures that apply to one student, within [from, to]. */
export async function closedDaysFor(
  dept: { id: string; parentId: string | null }, from: string, to: string,
): Promise<Map<string, string | null>> {
  const rows = await prisma.attendanceClosedDay.findMany({
    where: {
      date: { gte: dateOnly(from), lte: dateOnly(to) },
      OR: [{ departmentId: null }, { departmentId: { in: closureDepartments(dept) } }],
    },
    select: { date: true, reason: true },
  });
  return new Map(rows.map(r => [dateKey(r.date), r.reason]));
}

/** All closures in a date range (for computing many students at once). */
export async function closuresBetween(from: string, to: string) {
  return prisma.attendanceClosedDay.findMany({
    where:  { date: { gte: dateOnly(from), lte: dateOnly(to) } },
    select: { date: true, departmentId: true, reason: true },
  });
}

/** Pick the closures that apply to one student from a preloaded list. */
export function applicableClosures(
  all: { date: Date; departmentId: string | null; reason: string | null }[],
  dept: { id: string; parentId: string | null },
): Map<string, string | null> {
  const ids = new Set(closureDepartments(dept));
  const out = new Map<string, string | null>();
  for (const c of all) if (c.departmentId === null || ids.has(c.departmentId)) out.set(dateKey(c.date), c.reason);
  return out;
}

// ── Manage ────────────────────────────────────────────────────────────────────

const closureSelect = {
  id: true, date: true, reason: true, createdAt: true, departmentId: true,
  department: { select: { name: true } },
  createdBy:  { select: { fullName: true } },
} satisfies Prisma.AttendanceClosedDaySelect;

const view = (c: Prisma.AttendanceClosedDayGetPayload<{ select: typeof closureSelect }>) => ({
  id: c.id, date: dateKey(c.date), reason: c.reason,
  departmentId: c.departmentId, departmentName: c.department?.name ?? null,
  createdBy: c.createdBy.fullName, createdAt: c.createdAt.toISOString(),
});

export async function listClosedDays(user: ScopeUser, yearParam: unknown) {
  const mgr = await resolveClosureManager(user);
  const year = /^\d{4}$/.test(String(yearParam ?? '')) ? Number(yearParam) : new Date().getFullYear();
  const where: Prisma.AttendanceClosedDayWhereInput = {
    date: { gte: dateOnly(`${year}-01-01`), lte: dateOnly(`${year}-12-31`) },
    ...(mgr.kind === 'hod' ? { OR: [{ departmentId: null }, { departmentId: mgr.departmentId }] } : {}),
  };
  const [rows, departments] = await Promise.all([
    prisma.attendanceClosedDay.findMany({ where, orderBy: { date: 'asc' }, select: closureSelect }),
    mgr.kind === 'admin'
      ? prisma.department.findMany({ where: { isActive: true, parentId: null }, orderBy: { name: 'asc' }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  return {
    year,
    canChooseDepartment: mgr.kind === 'admin',
    ownDepartment: mgr.kind === 'hod' ? { id: mgr.departmentId, name: mgr.departmentName } : null,
    departments,
    closedDays: rows.map(r => ({ ...view(r), canDelete: mgr.kind === 'admin' || r.departmentId === mgr.departmentId })),
  };
}

export async function addClosedDays(user: ScopeUser, body: unknown) {
  const mgr = await resolveClosureManager(user);
  const b = (body ?? {}) as Record<string, unknown>;
  const from = b.from ?? b.date;
  const to = b.to ?? from;
  if (!isDateString(from) || !isDateString(to)) throw new AttendanceError(400, 'validation', 'Dates must be YYYY-MM-DD.');
  if (to < from) throw new AttendanceError(400, 'validation', 'The end date must be on or after the start date.');
  const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 200) || null : null;

  let departmentId: string | null;
  if (mgr.kind === 'hod') {
    departmentId = mgr.departmentId; // a head of department can only close their own department
  } else {
    departmentId = typeof b.departmentId === 'string' && b.departmentId ? b.departmentId : null;
    if (departmentId && !(await prisma.department.count({ where: { id: departmentId } }))) {
      throw new AttendanceError(400, 'validation', 'Unknown department.');
    }
  }

  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    dates.push(d);
    if (dates.length > MAX_RANGE_DAYS) throw new AttendanceError(400, 'validation', `Close at most ${MAX_RANGE_DAYS} days at once.`);
  }

  const existing = await prisma.attendanceClosedDay.findMany({
    where: { departmentId, date: { in: dates.map(dateOnly) } }, select: { date: true },
  });
  const taken = new Set(existing.map(e => dateKey(e.date)));
  const fresh = dates.filter(d => !taken.has(d));
  if (fresh.length) {
    await prisma.attendanceClosedDay.createMany({
      data: fresh.map(d => ({ date: dateOnly(d), departmentId, reason, createdById: user.userId })),
      skipDuplicates: true,
    });
  }
  await recalcAffected(departmentId);
  return { created: fresh.length, skipped: dates.length - fresh.length, departmentId };
}

export async function removeClosedDay(user: ScopeUser, id: string) {
  const mgr = await resolveClosureManager(user);
  const row = await prisma.attendanceClosedDay.findUnique({ where: { id }, select: { id: true, departmentId: true } });
  if (!row) throw new AttendanceError(404, 'not_found', 'That closed day no longer exists.');
  if (mgr.kind === 'hod' && row.departmentId !== mgr.departmentId) {
    throw new AttendanceError(403, 'forbidden', 'You can only remove closed days of your own department.');
  }
  await prisma.attendanceClosedDay.delete({ where: { id } });
  await recalcAffected(row.departmentId);
  return { id, removed: true };
}

/** Keep students.attendance in step for everyone a closure applies to. */
async function recalcAffected(departmentId: string | null) {
  const { recalcStudentAttendance } = await import('./matrix'); // avoid a load-time cycle
  const students = await prisma.studentRecord.findMany({
    where: departmentId ? { OR: [{ departmentId }, { department: { parentId: departmentId } }] } : {},
    select: { id: true },
  });
  for (let i = 0; i < students.length; i += 20) {
    await Promise.all(students.slice(i, i + 20).map(s => recalcStudentAttendance(s.id)));
  }
}
