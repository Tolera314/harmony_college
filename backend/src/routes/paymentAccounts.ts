/**
 * /api/payment-accounts — where students and applicants send money.
 *
 *   GET    /            public: active accounts, in display order
 *   GET    /manage      Finance Office: every account (active and hidden)
 *   POST   /            Finance Office: create
 *   PUT    /reorder     Finance Office: { ids: string[] } in the new order
 *   PUT    /:id         Finance Office: update
 *   DELETE /:id         Finance Office: delete
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { Role } from '../types/auth';

const router = Router();
const MANAGERS = [Role.FINANCE_OFFICER, Role.ADMIN, Role.SUPER_ADMIN];
const manage = [authenticate, requireRole(MANAGERS)];

const PUBLIC_FIELDS = {
  id: true, name: true, shortName: true, type: true, color: true, logo: true,
  accountName: true, accountNumber: true, status: true, sortOrder: true,
} as const;

// A logo is a site path, an https URL, or a small PNG/JPEG/WebP data URL (≤ 200 KB).
const logoSchema = z
  .string()
  .max(200_000)
  .refine(
    v => v.startsWith('/') || v.startsWith('https://') || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
    'Logo must be a site path, an https URL, or a PNG/JPEG/WebP image.',
  )
  .nullable();

const accountSchema = z.object({
  name:          z.string().trim().min(2).max(80),
  shortName:     z.string().trim().min(1).max(16),
  type:          z.enum(['bank', 'mobile']),
  color:         z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must be a hex value like #7B2C8F'),
  logo:          logoSchema.optional(),
  accountName:   z.string().trim().min(2).max(80),
  accountNumber: z.string().trim().max(40).regex(/^[0-9 \-]*$/, 'Account number may contain only digits, spaces and dashes'),
  status:        z.enum(['Active', 'Hidden']),
});

function fail(res: Response, err: unknown) {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input' });
    return;
  }
  if ((err as { code?: string })?.code === 'P2025') {
    res.status(404).json({ error: 'Payment account not found.' });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : 'Unexpected error' });
}

router.get('/', async (_req: Request, res: Response) => {
  try {
    const accounts = await prisma.paymentAccount.findMany({
      where: { status: 'Active' },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: PUBLIC_FIELDS,
    });
    res.json({ accounts });
  } catch (err) { fail(res, err); }
});

router.get('/manage', ...manage, async (_req: Request, res: Response) => {
  try {
    const accounts = await prisma.paymentAccount.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: PUBLIC_FIELDS,
    });
    res.json({ accounts });
  } catch (err) { fail(res, err); }
});

router.post('/', ...manage, async (req: Request, res: Response) => {
  try {
    const data = accountSchema.parse(req.body);
    const last = await prisma.paymentAccount.aggregate({ _max: { sortOrder: true } });
    const account = await prisma.paymentAccount.create({
      data: { ...data, logo: data.logo ?? null, sortOrder: (last._max.sortOrder ?? 0) + 1 },
      select: PUBLIC_FIELDS,
    });
    res.status(201).json({ account });
  } catch (err) { fail(res, err); }
});

router.put('/reorder', ...manage, async (req: Request, res: Response) => {
  try {
    const { ids } = z.object({ ids: z.array(z.string()).min(1).max(100) }).parse(req.body);
    await prisma.$transaction(ids.map((id, i) =>
      prisma.paymentAccount.update({ where: { id }, data: { sortOrder: i + 1 } }),
    ));
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.put('/:id', ...manage, async (req: Request, res: Response) => {
  try {
    const data = accountSchema.partial().parse(req.body);
    const account = await prisma.paymentAccount.update({
      where: { id: String(req.params.id) },
      data,
      select: PUBLIC_FIELDS,
    });
    res.json({ account });
  } catch (err) { fail(res, err); }
});

router.delete('/:id', ...manage, async (req: Request, res: Response) => {
  try {
    await prisma.paymentAccount.delete({ where: { id: String(req.params.id) } });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
