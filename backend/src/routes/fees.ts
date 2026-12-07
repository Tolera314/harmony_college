/**
 * Student fees — monthly plans + one-off fees, paid outside the app and proven by receipt upload.
 *
 * Finance Office  (/api/finance-officer/fees, roles FINANCE_OFFICER | ADMIN | SUPER_ADMIN)
 *   GET    /fee-plans                      every program's plan + custom fees + student count
 *   PUT    /fee-plans/:programId           { monthlyFee|null, months, dueDay, customFees?[] }
 *   GET    /fee-payments?programId=&status= newest first
 *   GET    /fee-students?programId=        each student + installments + summary
 *   PATCH  /fee-payments/:id/approve | /reject {reason?} | /restore
 *   GET    /fee-payments/:id/receipt       stream the private file
 *
 * Student  (/api/student/fees, role STUDENT)
 *   GET    /                               { studentId, name, plan, installments, summary, payments[] }
 *   POST   /  (multipart)                  { month | feeId, receipt, paymentMethod?, reference?, note? }
 *   GET    /:id/receipt                    own receipts only
 */

import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { randomBytes } from 'crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { Role } from '../types/auth';
import { createNotification } from '../services/notificationService';
import {
  PROGRAM_FEE_SELECT, buildSchedule, dbDate, feeStatusOf, hasPlan, localDate, monthLabel,
  scheduleForStudent, syncProgram, syncStudent, toDbDate, toPaymentInput, toPlanInputs,
} from '../services/finance/feeSchedule';

// ── Private receipt storage ─────────────────────────────────────────────────

export const RECEIPT_DIR = path.resolve(process.cwd(), process.env.FEE_RECEIPT_DIR ?? 'storage/fee-receipts');
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RECEIPT_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(RECEIPT_DIR, { recursive: true });
      cb(null, RECEIPT_DIR);
    },
    filename: (_req, file, cb) => cb(null, `${randomBytes(16).toString('hex')}${RECEIPT_TYPES[file.mimetype] ?? '.bin'}`),
  }),
  limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (RECEIPT_TYPES[file.mimetype]) cb(null, true);
    else cb(new Error('BAD_TYPE'));
  },
});

/** multer with friendly error messages. */
function receiptUpload(req: Request, res: Response, next: NextFunction) {
  upload.single('receipt')(req, res, (err: unknown) => {
    if (!err) return next();
    const msg = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
      ? 'The receipt is larger than 5 MB. Please upload a smaller photo or PDF.'
      : (err as Error)?.message === 'BAD_TYPE'
        ? 'The receipt must be a JPG, PNG, WebP image or a PDF.'
        : 'Could not read the uploaded receipt.';
    res.status(400).json({ error: msg });
  });
}

const removeFile = (file?: string | null) => {
  if (!file) return;
  const full = path.join(RECEIPT_DIR, path.basename(file));
  fs.unlink(full, () => {});
};

function streamReceipt(res: Response, p: { receiptPath: string; receiptMime: string | null; receiptName: string | null; id: string }) {
  const full = path.join(RECEIPT_DIR, path.basename(p.receiptPath));
  if (!fs.existsSync(full)) { res.status(404).json({ error: 'The receipt file is missing.' }); return; }
  res.setHeader('Content-Type', p.receiptMime ?? 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${(p.receiptName ?? p.id).replace(/[^\w.\- ]/g, '_')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(full).pipe(res);
}

function fail(res: Response, err: unknown) {
  if (err instanceof z.ZodError) {
    res.status(422).json({ error: err.issues[0]?.message ?? 'Invalid input' });
    return;
  }
  const status = (err as { status?: number })?.status;
  if (status) { res.status(status).json({ error: (err as Error).message }); return; }
  console.error('[fees]', err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });

async function notifyStudent(userId: string, title: string, message: string, type: string) {
  try {
    await createNotification({ userId, title, message, type, module: 'FINANCE', entityType: 'FeePayment', actionTab: 'financials' });
  } catch { /* best effort */ }
}

const itemLabel = (p: { month: string | null; feeName: string | null }) => (p.month ? monthLabel(p.month) : (p.feeName ?? 'this fee'));

// ═════════════════════════════════════════════════════════════════════════════
// Finance Office
// ═════════════════════════════════════════════════════════════════════════════

export const foFeesRouter = Router();
foFeesRouter.use(authenticate, requireRole([Role.FINANCE_OFFICER, Role.ADMIN, Role.SUPER_ADMIN]));

foFeesRouter.get('/fee-plans', async (_req, res) => {
  try {
    const programs = await prisma.program.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        ...PROGRAM_FEE_SELECT,
        name: true, code: true,
        department: { select: { name: true } },
        _count: { select: { studentRecords: true } },
      },
    });
    res.json({
      plans: programs.map(p => {
        return {
          programId: p.id, name: p.name, code: p.code, department: p.department?.name ?? null,
          monthlyFee: p.monthlyFee, months: p.feeMonths, dueDay: p.feeDueDay,
          customFees: [...p.programFees].sort((a, b) => a.sortOrder - b.sortOrder).map(f => ({
            id: f.id, name: f.name, amount: f.amount,
            dueType: f.dueDate ? 'date' : 'days',
            dueDays: f.dueDate ? null : (f.dueDays ?? 0),
            dueDate: f.dueDate ? dbDate(f.dueDate) : null,
          })),
          hasPlan: hasPlan(p),
          students: p._count.studentRecords,
        };
      }),
    });
  } catch (err) { fail(res, err); }
});

const customFeeSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, 'Give every custom payment a name.').max(80, 'Custom payment names can be at most 80 characters.'),
  amount: z.number().int('Amounts must be whole ETB.').min(1, 'Every custom payment needs an amount of at least 1 ETB.'),
  dueType: z.enum(['days', 'date']),
  dueDays: z.number().int().min(0).max(3650).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
}).superRefine((f, ctx) => {
  if (f.dueType === 'days' && (f.dueDays === null || f.dueDays === undefined))
    ctx.addIssue({ code: 'custom', message: `Enter how many days after registration "${f.name}" is due.` });
  if (f.dueType === 'date' && !f.dueDate)
    ctx.addIssue({ code: 'custom', message: `Pick the date "${f.name}" is due.` });
});

const planSchema = z.object({
  monthlyFee: z.number().int('Amounts must be whole ETB.').min(1, 'The monthly amount must be at least 1 ETB.').nullable(),
  months: z.number().int().min(1, 'Number of months must be between 1 and 36.').max(36, 'Number of months must be between 1 and 36.'),
  dueDay: z.number().int().min(1, 'The due day must be between 1 and 28.').max(28, 'The due day must be between 1 and 28.'),
  customFees: z.array(customFeeSchema).max(20, 'A program can have at most 20 custom payments.').optional(),
}).superRefine((p, ctx) => {
  const seen = new Set<string>();
  for (const f of p.customFees ?? []) {
    const k = f.name.trim().toLowerCase();
    if (seen.has(k)) ctx.addIssue({ code: 'custom', message: `"${f.name}" is listed twice. Use a different name.` });
    seen.add(k);
  }
});

foFeesRouter.put('/fee-plans/:programId', async (req: AuthRequest, res) => {
  try {
    const programId = String(req.params.programId);
    const body = planSchema.parse(req.body);
    const program = await prisma.program.findUnique({ where: { id: programId }, select: { id: true } });
    if (!program) throw httpError(404, 'Program not found.');

    await prisma.$transaction(async tx => {
      await tx.program.update({
        where: { id: programId },
        data: { monthlyFee: body.monthlyFee, feeMonths: body.months, feeDueDay: body.dueDay },
      });
      if (body.customFees) {
        const existing = await tx.programFee.findMany({ where: { programId }, select: { id: true } });
        const keep = new Set(body.customFees.filter(f => f.id).map(f => f.id!));
        const known = new Set(existing.map(f => f.id));
        for (const id of keep) if (!known.has(id)) throw httpError(422, 'One of the custom payments no longer exists. Reload and try again.');
        const remove = existing.filter(f => !keep.has(f.id)).map(f => f.id);
        if (remove.length) await tx.programFee.deleteMany({ where: { id: { in: remove } } });
        for (const [i, f] of body.customFees.entries()) {
          const data = {
            name: f.name.trim(), amount: f.amount, sortOrder: i,
            dueDays: f.dueType === 'days' ? (f.dueDays ?? 0) : null,
            dueDate: f.dueType === 'date' && f.dueDate ? toDbDate(f.dueDate) : null,
          };
          if (f.id) await tx.programFee.update({ where: { id: f.id }, data });
          else await tx.programFee.create({ data: { ...data, programId } });
        }
      }
    });
    const synced = await syncProgram(programId);
    res.json({ ok: true, studentsUpdated: synced });
  } catch (err) { fail(res, err); }
});

const PAYMENT_LIST_SELECT = {
  id: true, month: true, programFeeId: true, feeName: true, dueDate: true, amount: true, status: true,
  paymentMethod: true, reference: true, note: true, rejectionReason: true, submittedAt: true, reviewedAt: true,
  receiptMime: true, receiptName: true,
  reviewedBy: { select: { fullName: true } },
  program: { select: { id: true, name: true } },
  studentRecord: { select: { id: true, studentId: true, user: { select: { fullName: true, phone: true } } } },
} as const;

type PaymentListRow = {
  id: string; month: string | null; feeName: string | null; dueDate: Date; amount: number; status: string;
  paymentMethod: string | null; reference: string | null; note: string | null; rejectionReason: string | null;
  submittedAt: Date; reviewedAt: Date | null; receiptMime: string | null; receiptName: string | null;
  reviewedBy: { fullName: string | null } | null; program: { id: string; name: string } | null;
  studentRecord: { id: string; studentId: string; user: { fullName: string | null; phone: string | null } };
};

const shapePayment = (p: PaymentListRow) => ({
  id: p.id, month: p.month, feeName: p.feeName, label: itemLabel(p),
  dueDate: dbDate(p.dueDate), amount: p.amount, status: p.status,
  paymentMethod: p.paymentMethod, reference: p.reference, note: p.note, rejectionReason: p.rejectionReason,
  submittedAt: p.submittedAt.toISOString(), reviewedAt: p.reviewedAt?.toISOString() ?? null,
  reviewedBy: p.reviewedBy?.fullName ?? null,
  late: localDate(p.submittedAt) > dbDate(p.dueDate),
  receiptMime: p.receiptMime, receiptName: p.receiptName,
  program: p.program, student: {
    id: p.studentRecord.id, studentId: p.studentRecord.studentId,
    name: p.studentRecord.user.fullName ?? p.studentRecord.studentId, phone: p.studentRecord.user.phone,
  },
});

foFeesRouter.get('/fee-payments', async (req, res) => {
  try {
    const programId = typeof req.query.programId === 'string' && req.query.programId ? req.query.programId : undefined;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const rows = await prisma.feePayment.findMany({
      where: { ...(programId && { programId }), ...(status && { status }) },
      orderBy: { submittedAt: 'desc' },
      select: PAYMENT_LIST_SELECT,
      take: 500,
    });
    res.json({ payments: rows.map(shapePayment) });
  } catch (err) { fail(res, err); }
});

foFeesRouter.get('/fee-students', async (req, res) => {
  try {
    const programId = typeof req.query.programId === 'string' && req.query.programId ? req.query.programId : undefined;
    const students = await prisma.studentRecord.findMany({
      where: { ...(programId && { programId }) },
      orderBy: { admittedAt: 'desc' },
      take: 1000,
      select: {
        id: true, studentId: true, admittedAt: true, feeStatus: true,
        user: { select: { fullName: true, phone: true } },
        program: { select: { ...PROGRAM_FEE_SELECT, name: true } },
        feePayments: true,
      },
    });
    const today = localDate();
    res.json({
      students: students.map(s => {
        const { plan, customFees } = toPlanInputs(s.program);
        const schedule = buildSchedule({
          plan, customFees, registered: localDate(s.admittedAt), today, payments: s.feePayments.map(toPaymentInput),
        });
        return {
          id: s.id, studentId: s.studentId, name: s.user.fullName ?? s.studentId, phone: s.user.phone,
          program: { id: s.program.id, name: s.program.name }, registered: localDate(s.admittedAt),
          feeStatus: feeStatusOf(schedule.summary),
          installments: schedule.installments, summary: schedule.summary,
        };
      }),
    });
  } catch (err) { fail(res, err); }
});

async function review(req: AuthRequest, res: Response, action: 'approve' | 'reject' | 'restore') {
  try {
    const id = String(req.params.id);
    const current = await prisma.feePayment.findUnique({
      where: { id },
      select: { status: true, studentRecordId: true, month: true, feeName: true, studentRecord: { select: { userId: true } } },
    });
    if (!current) throw httpError(404, 'Payment not found.');
    const reason = action === 'reject'
      ? z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body ?? {}).reason || null
      : null;

    if (action !== 'restore' && current.status !== 'Pending Verification')
      throw httpError(409, `This receipt is already ${current.status === 'Confirmed' ? 'confirmed' : 'rejected'}. Restore it to Pending first.`);
    if (action === 'restore' && current.status === 'Pending Verification')
      throw httpError(409, 'This receipt is already waiting to be checked.');

    const updated = await prisma.feePayment.update({
      where: { id },
      data: action === 'restore'
        ? { status: 'Pending Verification', reviewedById: null, reviewedAt: null, rejectionReason: null }
        : {
            status: action === 'approve' ? 'Confirmed' : 'Rejected',
            reviewedById: req.user!.userId, reviewedAt: new Date(), rejectionReason: reason,
          },
      select: PAYMENT_LIST_SELECT,
    });
    await syncStudent(current.studentRecordId);

    const what = itemLabel(current);
    if (action === 'approve')
      void notifyStudent(current.studentRecord.userId, 'Payment confirmed', `Your payment for ${what} has been confirmed. Thank you.`, 'SUCCESS');
    if (action === 'reject')
      void notifyStudent(current.studentRecord.userId, 'Receipt not accepted',
        `Your receipt for ${what} was not accepted${reason ? `: ${reason}` : '.'} Please send it again.`, 'WARNING');

    res.json({ payment: shapePayment(updated) });
  } catch (err) { fail(res, err); }
}
foFeesRouter.patch('/fee-payments/:id/approve', (req, res) => review(req as AuthRequest, res, 'approve'));
foFeesRouter.patch('/fee-payments/:id/reject', (req, res) => review(req as AuthRequest, res, 'reject'));
foFeesRouter.patch('/fee-payments/:id/restore', (req, res) => review(req as AuthRequest, res, 'restore'));

foFeesRouter.get('/fee-payments/:id/receipt', async (req, res) => {
  try {
    const p = await prisma.feePayment.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, receiptPath: true, receiptMime: true, receiptName: true },
    });
    if (!p) throw httpError(404, 'Payment not found.');
    streamReceipt(res, p);
  } catch (err) { fail(res, err); }
});

// ═════════════════════════════════════════════════════════════════════════════
// Student
// ═════════════════════════════════════════════════════════════════════════════

export const studentFeesRouter = Router();
studentFeesRouter.use(authenticate, requireRole([Role.STUDENT]));

const submitLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => (req as AuthRequest).user?.userId ?? req.ip ?? 'anon',
  message: { error: 'Too many uploads. Please wait a minute and try again.' },
});

async function myStudentRecord(req: AuthRequest) {
  const s = await prisma.studentRecord.findUnique({
    where: { userId: req.user!.userId },
    select: { id: true, studentId: true, programId: true, user: { select: { fullName: true } }, program: { select: { name: true } } },
  });
  if (!s) throw httpError(404, 'Your student record was not found. Please contact the Registrar.');
  return s;
}

studentFeesRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const me = await myStudentRecord(req);
    const schedule = await scheduleForStudent(me.id);
    const payments = await prisma.feePayment.findMany({
      where: { studentRecordId: me.id },
      orderBy: { submittedAt: 'desc' },
      select: {
        id: true, month: true, feeName: true, programFeeId: true, dueDate: true, amount: true, status: true,
        paymentMethod: true, reference: true, note: true, rejectionReason: true, submittedAt: true, reviewedAt: true,
        receiptMime: true, receiptName: true,
      },
    });
    res.json({
      studentId: me.studentId,
      name: me.user.fullName,
      program: { id: me.programId, name: me.program.name },
      plan: schedule?.plan ?? null,
      installments: schedule?.installments ?? [],
      summary: schedule?.summary ?? null,
      payments: payments.map(p => ({
        ...p, label: itemLabel(p), dueDate: dbDate(p.dueDate),
        submittedAt: p.submittedAt.toISOString(), reviewedAt: p.reviewedAt?.toISOString() ?? null,
      })),
    });
  } catch (err) { fail(res, err); }
});

const submitSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  feeId: z.string().min(1).optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  reference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(500).optional(),
}).refine(b => !!b.month !== !!b.feeId, 'Choose which month or fee this receipt is for.');

studentFeesRouter.post('/', submitLimiter, receiptUpload, async (req: AuthRequest, res) => {
  const file = req.file;
  let stored = false; // once the row points at the file, it must not be deleted
  try {
    if (!file) throw httpError(400, 'Upload a screenshot or photo of your payment receipt.');
    const body = submitSchema.parse(req.body ?? {});
    const me = await myStudentRecord(req);
    const schedule = await scheduleForStudent(me.id);
    if (!schedule?.plan) throw httpError(400, 'Fees are not set up for your program yet.');

    const key = body.month ?? `fee-${body.feeId}`;
    const item = schedule.installments.find(i => i.key === key);
    if (!item) throw httpError(404, 'That payment is not part of your fee schedule.');
    if (item.status === 'Pending Verification') throw httpError(409, `Your receipt for ${item.name} is already waiting for the Finance Office.`);
    if (item.status === 'Confirmed') throw httpError(409, `${item.name} is already paid.`);

    const data = {
      // Amount and due date always come from the schedule, never from the client.
      amount: item.amount,
      dueDate: toDbDate(item.dueDate),
      programId: me.programId,
      feeName: item.kind === 'custom' ? item.name : null,
      status: 'Pending Verification',
      receiptPath: file.filename,
      receiptName: file.originalname.slice(0, 120),
      receiptMime: file.mimetype,
      paymentMethod: body.paymentMethod || null,
      reference: body.reference || null,
      note: body.note || null,
      submittedAt: new Date(),
      rejectionReason: null, reviewedById: null, reviewedAt: null,
    };

    let saved;
    if (item.paymentId) {
      // Re-send after a rejection: same row, new file, review cleared.
      const old = await prisma.feePayment.findUnique({ where: { id: item.paymentId }, select: { receiptPath: true } });
      saved = await prisma.feePayment.update({ where: { id: item.paymentId }, data });
      stored = true;
      if (old?.receiptPath && old.receiptPath !== file.filename) removeFile(old.receiptPath);
    } else {
      saved = await prisma.feePayment.create({
        data: { ...data, studentRecordId: me.id, month: item.month, programFeeId: item.feeId },
      });
      stored = true;
    }
    await syncStudent(me.id);
    res.status(201).json({ payment: { id: saved.id, status: saved.status, label: item.name, amount: saved.amount } });
  } catch (err) {
    if (!stored) removeFile(file?.filename);
    if ((err as { code?: string })?.code === 'P2002') {
      res.status(409).json({ error: 'A receipt for this payment was already sent.' });
      return;
    }
    fail(res, err);
  }
});

studentFeesRouter.get('/:id/receipt', async (req: AuthRequest, res) => {
  try {
    const me = await myStudentRecord(req);
    const p = await prisma.feePayment.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, studentRecordId: true, receiptPath: true, receiptMime: true, receiptName: true },
    });
    if (!p) throw httpError(404, 'Payment not found.');
    if (p.studentRecordId !== me.id) throw httpError(403, 'You can only view your own receipts.');
    streamReceipt(res, p);
  } catch (err) { fail(res, err); }
});
