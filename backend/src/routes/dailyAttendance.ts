/**
 * Daily QR + GPS attendance routes (mounted at /api).
 *
 * Admin       GET  /attendance-qr               overview (settings, active code, history, today's counts)
 *             POST /attendance-qr               generate / regenerate (old code stops working at once)
 *             POST /attendance-qr/deactivate
 *             GET|PUT /attendance-settings
 *             GET  /attendance-check-ins        audit log (?date=&result=&studentId=)
 * Staff       GET  /attendance-qr/active        the active code, to display (admin + instructor)
 *             POST /attendance/matrix/mark      mark / correct / clear one day
 * Student     GET  /student/attendance/today
 *             POST /student/attendance/check-in (6 attempts / minute / user)
 * Admin/HOD   GET|POST /attendance/closed-days, DELETE /attendance/closed-days/:id
 *             days with no class: grey on the matrix, never counted as absent
 * All roles   GET  /attendance/matrix?year=     scoped by role
 */
import { Router, Response, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { Role } from '@prisma/client';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { AttendanceError } from '../services/dailyAttendance/settings';
import { getSettings, updateSettings } from '../services/dailyAttendance/settings';
import { deactivateCode, generateCode, getActiveCode, getAdminOverview } from '../services/dailyAttendance/qrCodes';
import { checkIn, getToday, listCheckIns } from '../services/dailyAttendance/checkIn';
import { getMatrix, markDay } from '../services/dailyAttendance/matrix';
import { addClosedDays, listClosedDays, removeClosedDay } from '../services/dailyAttendance/closedDays';
import { orgName, qrPrefix } from '../services/dailyAttendance/config';

const router = Router();

const ADMIN      = [Role.ADMIN, Role.SUPER_ADMIN];
const STAFF      = [Role.ADMIN, Role.SUPER_ADMIN, Role.INSTRUCTOR];
const admin      = [authenticate, requireRole(ADMIN)];
const staff      = [authenticate, requireRole(STAFF)];
const student    = [authenticate, requireRole([Role.STUDENT])];

/** 6 check-in attempts per minute per user. */
export const checkInLimiter: RequestHandler = rateLimit({
  windowMs: 60_000,
  max: 6,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => `checkin:${(req as AuthRequest).user?.userId ?? 'anon'}`,
  handler: (_req, res) => {
    res.status(429).json({ error: 'Too many check-in attempts. Wait a minute, then try again.', reason: 'rate_limited' });
  },
});

function send(res: Response, e: unknown) {
  if (e instanceof AttendanceError) {
    res.status(e.status).json({ error: e.message, reason: e.reason });
    return;
  }
  console.error('[daily-attendance]', e instanceof Error ? e.message : e);
  res.status(500).json({ error: 'Something went wrong. Please try again.', reason: 'server_error' });
}

const meta = (req: AuthRequest) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null });
const who  = (req: AuthRequest) => ({ userId: req.user!.userId, role: req.user!.role, roles: req.user!.roles ?? [] });

// ── Admin ─────────────────────────────────────────────────────────────────────

router.get('/attendance-qr', ...admin, async (_req: AuthRequest, res) => {
  try { res.json(await getAdminOverview()); } catch (e) { send(res, e); }
});

router.post('/attendance-qr', ...admin, async (req: AuthRequest, res) => {
  try { res.status(201).json(await generateCode(req.user!.userId)); } catch (e) { send(res, e); }
});

router.post('/attendance-qr/deactivate', ...admin, async (req: AuthRequest, res) => {
  try { res.json(await deactivateCode(req.user!.userId)); } catch (e) { send(res, e); }
});

router.get('/attendance-settings', ...admin, async (_req, res) => {
  try { res.json(await getSettings()); } catch (e) { send(res, e); }
});

router.put('/attendance-settings', ...admin, async (req: AuthRequest, res) => {
  try { res.json(await updateSettings(req.body, req.user!.userId)); } catch (e) { send(res, e); }
});

router.get('/attendance-check-ins', ...admin, async (req, res) => {
  try { res.json({ checkIns: await listCheckIns(req.query) }); } catch (e) { send(res, e); }
});

// ── Staff ─────────────────────────────────────────────────────────────────────

/** Instructors may display the code; only admins can change it. */
router.get('/attendance-qr/active', ...staff, async (_req, res) => {
  try {
    const settings = await getSettings();
    res.json({ orgName: orgName(), prefix: qrPrefix(), active: await getActiveCode(), hours: settings.hours, configured: settings.configured });
  } catch (e) { send(res, e); }
});

router.post('/attendance/matrix/mark', ...staff, async (req: AuthRequest, res) => {
  try { res.json(await markDay(who(req), req.body)); } catch (e) { send(res, e); }
});

// ── Student ───────────────────────────────────────────────────────────────────

router.get('/student/attendance/today', ...student, async (req: AuthRequest, res) => {
  try { res.json(await getToday(req.user!.userId)); } catch (e) { send(res, e); }
});

router.post('/student/attendance/check-in', ...student, checkInLimiter, async (req: AuthRequest, res) => {
  try { res.status(201).json(await checkIn(req.user!.userId, req.body ?? {}, meta(req))); } catch (e) { send(res, e); }
});

// ── Closed days (admin: any department / whole college; HOD: own department) ──

const closureManagers = [authenticate, requireRole([Role.ADMIN, Role.SUPER_ADMIN, Role.DEPARTMENT_HEAD])];

router.get('/attendance/closed-days', ...closureManagers, async (req: AuthRequest, res) => {
  try { res.json(await listClosedDays(who(req), req.query.year)); } catch (e) { send(res, e); }
});

router.post('/attendance/closed-days', ...closureManagers, async (req: AuthRequest, res) => {
  try { res.status(201).json(await addClosedDays(who(req), req.body)); } catch (e) { send(res, e); }
});

router.delete('/attendance/closed-days/:id', ...closureManagers, async (req: AuthRequest, res) => {
  try { res.json(await removeClosedDay(who(req), String(req.params.id))); } catch (e) { send(res, e); }
});

// ── Everyone (scoped) ─────────────────────────────────────────────────────────

router.get('/attendance/matrix', authenticate, async (req: AuthRequest, res) => {
  try { res.json(await getMatrix(who(req), req.query.year)); } catch (e) { send(res, e); }
});

export default router;
