import 'dotenv/config';
import http from 'http';
import express from 'express';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'path';

import authRouter           from './routes/auth';
import uploadRouter         from './routes/upload';
import advisorRouter        from './routes/advisor';
import chatRouter           from './routes/chat';
import messagesRouter       from './routes/messages';
import studentRouter        from './routes/student';
import registrarRouter      from './routes/registrar';
import studentDashRouter    from './routes/studentDashboard';
import attendanceRouter     from './routes/attendance';
import dailyAttendanceRouter from './routes/dailyAttendance';
import instructorRouter     from './routes/instructor';
import departmentHeadRouter from './routes/departmentHead';
import hrRouter             from './routes/hr';
import studentOnboarding    from './routes/studentOnboarding';
import financeOfficerRouter from './routes/financeOfficer';
import staffPaymentsRouter from './routes/staffPayments';
import aiRouter             from './routes/ai';
import adminRouter          from './routes/admin';
import { adminInvitationsRouter } from './routes/adminInvitations';
import notificationsRouter  from './routes/notifications';
import paymentAccountsRouter from './routes/paymentAccounts';
import { foFeesRouter, studentFeesRouter } from './routes/fees';
import { initSocket }       from './lib/socket';
import { startContractExpiryJob } from './services/hr/hrContractExpiryJob';
import {
  loginLimiter, registerLimiter, refreshLimiter,
  verifyLimiter, resendLimiter, verifyStatusLimiter,
  forgotPasswordLimiter, resetPasswordLimiter,
  sendMessageLimiter, listConversationsLimiter,
} from './lib/rateLimit';
import { authenticate } from './middleware/auth';

const app          = express();
// const PORT         = parseInt(process.env.PORT ?? '4000', 10);
const PORT = parseInt(process.env.PORT ?? '5000', 10);
const FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:3001';
const UPLOAD_DIR   = path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads');

// ── Security headers ──────────────────────────────────────────────────────────
app.use(
  helmet({
    contentSecurityPolicy:     false,
    crossOriginEmbedderPolicy: false,
  })
);

// ── Core middleware ───────────────────────────────────────────────────────────
app.use(cors({ origin: FRONTEND_URL, credentials: true }));
app.use(cookieParser());
// Payment-account logos travel as small data URLs, so this route accepts larger bodies.
app.use('/api/payment-accounts', express.json({ limit: '300kb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Auth-specific rate limiters ───────────────────────────────────────────────
app.use('/api/auth/login',                    loginLimiter);
app.use('/api/auth/signin',                   loginLimiter);
app.use('/api/auth/register',                 registerLimiter);
app.use('/api/auth/refresh',                  refreshLimiter);
app.use('/api/auth/verify/phone',             verifyLimiter);
app.use('/api/auth/verify/email',             verifyLimiter);
app.use('/api/auth/verify/resend',            resendLimiter);
app.use('/api/auth/verification-status',      verifyStatusLimiter);
app.use('/api/auth/forgot-password',          forgotPasswordLimiter);
app.use('/api/auth/forgot-password/phone-otp', resetPasswordLimiter);
app.use('/api/auth/reset-password',           resetPasswordLimiter);
app.use('/api/auth/reset-password/validate',  verifyStatusLimiter);
// ── Messaging rate limits ─────────────────────────────────────────────────────
app.use('/api/messages/conversations',        listConversationsLimiter);
app.use('/api/messages/conversations/:id/messages', sendMessageLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth',               authRouter);
// Daily QR + GPS attendance (its own paths; mounted before /api/student and /api/attendance)
app.use('/api',                    dailyAttendanceRouter);
app.use('/api/notifications',      authenticate, notificationsRouter);
app.use('/api/upload',             authenticate, uploadRouter);
app.use('/api/advisor',            authenticate, advisorRouter);
app.use('/api/chat',               chatRouter);
app.use('/api/messages',           messagesRouter);
app.use('/api/student/fees',       studentFeesRouter);
app.use('/api/student',            studentRouter);
app.use('/api/student/onboarding', studentOnboarding);
app.use('/api/student/dashboard',  studentDashRouter);
app.use('/api/registrar',          registrarRouter);
app.use('/api/instructor',         instructorRouter);
app.use('/api/department-head',   departmentHeadRouter);
app.use('/api/hr',                 hrRouter);
app.use('/api/admin/invitations',  adminInvitationsRouter);
app.use('/api/admin',              adminRouter);
app.use('/api/finance-officer/fees', foFeesRouter);
app.use('/api/finance-officer',    financeOfficerRouter);
app.use('/api/payment-accounts',   paymentAccountsRouter);
app.use('/api/staff-payments',     staffPaymentsRouter);
app.use('/api/attendance',         attendanceRouter);
app.use('/api/ai',                 aiRouter);

// Public programs list (no auth)
app.get('/api/programs', async (_req, res) => {
  try {
    const { prisma } = await import('./lib/prisma');
    const programs = await prisma.program.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        code: true,
        durationYears: true,
        department: { select: { id: true, name: true, code: true } },
      },
    });
    res.json(programs);
  } catch {
    res.status(500).json({ error: 'Failed to fetch programs' });
  }
});

// Public departments list (no auth)
app.get('/api/departments', async (req, res) => {
  try {
    const { prisma } = await import('./lib/prisma');
    const programType = req.query.programType as string | undefined;
    const where: any = { isActive: true };
    if (programType === 'SHORT_PROGRAM' || programType === 'TVET') {
      where.programType = programType;
    }
    const departments = await prisma.department.findMany({
      where,
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        code: true,
        description: true,
        programType: true,
      },
    });
    res.json(departments);
  } catch {
    res.status(500).json({ error: 'Failed to fetch departments' });
  }
});

// Public certificate verification (no auth)
const certVerifyLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many verification requests. Please wait a minute.' } });
app.get('/api/verify-certificate/:code', certVerifyLimiter, async (req, res) => {
  try {
    const { verifyCertificate } = await import('./services/registrar/certificateService');
    const result = await verifyCertificate(String(req.params.code));
    res.json(result);
  } catch {
    res.status(500).json({ error: 'Verification failed' });
  }
});

// ── Health ────────────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }));

// ── HTTP + Socket.io server ───────────────────────────────────────────────────
const httpServer = http.createServer(app);
const io = initSocket(httpServer, FRONTEND_URL);

// ── Restore attendance auto-close timers on restart ───────────────────────────
// Delay 5 s to allow the Neon serverless DB connection pool to warm up first.
setTimeout(() => {
  import('./services/attendance/attendanceService').then(svc => {
    svc.restoreAutoCloseTimers().catch((err: unknown) => {
      console.error('[startup] Failed to restore attendance auto-close timers:', err);
    });
  });
}, 5000);

// ── HR: start daily contract expiry check ─────────────────────────────────────
// Delay 6 s for the same reason — Neon wakes on first query, not on connect.
setTimeout(() => {
  startContractExpiryJob();
  import('./lib/ensureDepartments').then(m => m.ensureRealDepartments().catch(console.error));
}, 6000);

httpServer.listen(PORT, () => {
  console.log(`🚀  Harmony College API  →  http://localhost:${PORT}`);
  console.log(`🔌  Socket.io ready      →  ws://localhost:${PORT}`);
  console.log(`    CORS origin: ${FRONTEND_URL}`);
});

export { app, io };
 
