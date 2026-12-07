/**
 * "Copy Invitation Link" delivery vs. the existing "Send Email Invitation".
 * Both methods share one invitation model and token pipeline; these tests
 * check they behave independently.
 */
process.env.EMAIL_PROVIDER = 'console'; // never send real email from tests

import request from 'supertest';
import testApp from './testApp';
import { prisma } from '../lib/prisma';
import { Role, AccountStatus, InvitationDeliveryMethod } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { signAccessToken } from '../lib/auth';
import { ConsoleEmailProvider } from '../lib/providers/consoleEmailProvider';
import { verifyCode } from '../services/verification';

const DOMAIN = '.linkinv.test@harmony.edu.et';
const sha256 = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const tokenFrom = (link: string) => new URL(link).searchParams.get('token')!;

describe('Staff invitations: Copy Link vs Send Email', () => {
  jest.setTimeout(60000);

  let adminCookie: string;
  let hrCookie: string;
  let department: { id: string; name: string };
  let inviteEmailSpy: jest.SpyInstance;
  let verifyEmailSpy: jest.SpyInstance;

  const payload = (local: string, overrides: Record<string, unknown> = {}) => ({
    fullName:       `Link Test ${local}`,
    email:          `${local}${DOMAIN}`,
    phone:          `+2519${crypto.randomInt(10_000_000, 99_999_999)}`,
    role:           Role.INSTRUCTOR,
    departmentId:   department.id,
    gender:         'FEMALE',
    employmentType: 'FULL_TIME',
    basicSalary:    20000,
    ...overrides,
  });

  async function cookieFor(role: Role, local: string) {
    const user = await prisma.user.create({
      data: {
        fullName: `${role} ${local}`, email: `${local}${DOMAIN}`,
        passwordHash: await bcrypt.hash('Password123', 10),
        role, status: AccountStatus.ACTIVE, emailVerified: true,
      },
    });
    const session = await prisma.session.create({
      data: { userId: user.id, refreshTokenHash: 'test', expiresAt: new Date(Date.now() + 3600000), lastUsedAt: new Date() },
    });
    const token = await signAccessToken({
      userId: user.id, sessionId: session.id, email: user.email, role, roles: [role],
      status: user.status, profileCompleted: true,
    });
    return `accessToken=${token}`;
  }

  async function cleanup() {
    const emails = { contains: DOMAIN };
    await prisma.staffInvitation.deleteMany({ where: { OR: [{ email: emails }, { invitedByUser: { email: emails } }] } });
    await prisma.hREmployee.deleteMany({ where: { email: emails } });
    const users = await prisma.user.findMany({ where: { email: emails }, select: { id: true } });
    const ids = users.map(u => u.id);
    await prisma.instructorRecord.deleteMany({ where: { userId: { in: ids } } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  beforeAll(async () => {
    await cleanup();
    department = await prisma.department.findFirst({ where: { code: 'CS_LINK_TEST' }, select: { id: true, name: true } })
      ?? await prisma.department.create({
        data: { name: 'Link Invitation Test Dept', code: 'CS_LINK_TEST', isActive: true },
        select: { id: true, name: true },
      });
    adminCookie = await cookieFor(Role.ADMIN, 'admin');
    hrCookie    = await cookieFor(Role.HR_OFFICER, 'hr');
  });

  beforeEach(() => {
    inviteEmailSpy = jest.spyOn(ConsoleEmailProvider.prototype, 'sendStaffInvitationEmail');
    verifyEmailSpy = jest.spyOn(ConsoleEmailProvider.prototype, 'sendVerificationEmail');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.STAFF_INVITATION_EXPIRY_HOURS;
  });
  afterAll(cleanup);

  // ── Send Email Invitation (existing behaviour) ────────────────────────────
  it('EMAIL: sends the invitation email and activates the account on accept', async () => {
    const res = await request(testApp).post('/api/admin/invitations').set('Cookie', [adminCookie]).send(payload('emailflow'));
    expect(res.status).toBe(201);
    expect(res.body.invitation.deliveryMethod).toBe(InvitationDeliveryMethod.EMAIL);
    expect(inviteEmailSpy).toHaveBeenCalledTimes(1);

    const accept = await request(testApp).post('/api/auth/invitations/accept')
      .send({ token: tokenFrom(res.body.invitationLink), password: 'Password123' });
    expect(accept.status).toBe(200);
    expect(accept.body.requiresEmailVerification).toBeUndefined();
    expect(accept.body.user.status).toBe(AccountStatus.ACTIVE);
    expect(accept.headers['set-cookie']).toBeDefined();
    expect(verifyEmailSpy).not.toHaveBeenCalled();
  });

  // ── Copy Invitation Link ──────────────────────────────────────────────────
  it('LINK: sends no email, returns a link, and stores only the token hash', async () => {
    const res = await request(testApp).post('/api/admin/invitations').set('Cookie', [adminCookie])
      .send(payload('linkcreate', { deliveryMethod: 'LINK' }));
    expect(res.status).toBe(201);
    expect(inviteEmailSpy).not.toHaveBeenCalled();
    expect(res.body.invitation.deliveryMethod).toBe(InvitationDeliveryMethod.LINK);
    expect(res.body.invitation.status).toBe('PENDING');
    expect(res.body.message).toMatch(/link created/i);

    const raw = tokenFrom(res.body.invitationLink);
    expect(raw).toMatch(/^[a-f0-9]{64}$/);
    const stored = await prisma.staffInvitation.findUnique({ where: { id: res.body.invitation.id } });
    expect(stored!.tokenHash).toBe(sha256(raw));
    expect(stored!.tokenHash).not.toBe(raw);
  });

  it('LINK: accept keeps the assigned role/department, requires email verification, and is single-use', async () => {
    const res = await request(testApp).post('/api/admin/invitations').set('Cookie', [adminCookie])
      .send(payload('linkaccept', { deliveryMethod: 'LINK' }));
    const token = tokenFrom(res.body.invitationLink);
    const email = `linkaccept${DOMAIN}`;

    const validate = await request(testApp).get(`/api/auth/invitations/validate?token=${token}`);
    expect(validate.body).toMatchObject({ isValid: true, role: Role.INSTRUCTOR, departmentId: department.id, deliveryMethod: 'LINK' });

    // Tampering attempt: extra fields must be ignored
    const accept = await request(testApp).post('/api/auth/invitations/accept')
      .send({ token, password: 'Password123', role: Role.SUPER_ADMIN, departmentId: crypto.randomUUID() });
    expect(accept.status).toBe(200);
    expect(accept.body.requiresEmailVerification).toBe(true);
    expect(accept.headers['set-cookie']).toBeUndefined(); // no session yet

    const user = await prisma.user.findFirst({ where: { email }, include: { instructorRecord: true } });
    expect(user!.role).toBe(Role.INSTRUCTOR);
    expect(user!.instructorRecord?.departmentId).toBe(department.id);
    expect(user!.status).toBe(AccountStatus.PENDING_VERIFICATION);
    expect(user!.emailVerified).toBe(false);
    expect(verifyEmailSpy).toHaveBeenCalledTimes(1);
    expect(verifyEmailSpy.mock.calls[0][0]).toBe(email);

    const inv = await prisma.staffInvitation.findUnique({ where: { id: res.body.invitation.id } });
    expect(inv!.acceptedAt).not.toBeNull();

    // Single use
    const again = await request(testApp).post('/api/auth/invitations/accept').send({ token, password: 'Password123' });
    expect(again.status).toBe(400);
    expect(again.body.error).toMatch(/already been accepted/i);

    // Sign-in blocked until verified
    const blocked = await request(testApp).post('/api/auth/login').send({ identifier: email, password: 'Password123' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('EMAIL_VERIFICATION_REQUIRED');

    // Verify with the code from the verification email → sign-in works
    const link: string = verifyEmailSpy.mock.calls[0][1].verificationLink;
    const verified = await verifyCode(user!.id, new URL(link).searchParams.get('token')!, 'email');
    expect(verified.ok).toBe(true);
    const ok = await request(testApp).post('/api/auth/login').send({ identifier: email, password: 'Password123' });
    expect(ok.status).toBe(200);
  });

  it('expiry is configurable and expired links are rejected', async () => {
    process.env.STAFF_INVITATION_EXPIRY_HOURS = '2';
    const res = await request(testApp).post('/api/admin/invitations').set('Cookie', [adminCookie])
      .send(payload('expiry', { deliveryMethod: 'LINK' }));
    const hours = (new Date(res.body.invitation.expiresAt).getTime() - Date.now()) / 3600000;
    expect(hours).toBeGreaterThan(1.9);
    expect(hours).toBeLessThanOrEqual(2);

    await prisma.staffInvitation.update({ where: { id: res.body.invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const token = tokenFrom(res.body.invitationLink);
    const validate = await request(testApp).get(`/api/auth/invitations/validate?token=${token}`);
    expect(validate.body).toMatchObject({ isValid: false, reason: 'EXPIRED' });
    const accept = await request(testApp).post('/api/auth/invitations/accept').send({ token, password: 'Password123' });
    expect(accept.status).toBe(400);

    const list = await request(testApp).get(`/api/admin/invitations?status=EXPIRED&search=expiry${DOMAIN}`).set('Cookie', [adminCookie]);
    expect(list.body.invitations.map((i: any) => i.id)).toContain(res.body.invitation.id);
  });

  it('regenerating a link invalidates the old one without emailing; revoke blocks it', async () => {
    const res = await request(testApp).post('/api/admin/invitations').set('Cookie', [adminCookie])
      .send(payload('regen', { deliveryMethod: 'LINK' }));
    const oldToken = tokenFrom(res.body.invitationLink);

    const regen = await request(testApp).post(`/api/admin/invitations/${res.body.invitation.id}/resend`)
      .set('Cookie', [adminCookie]).send({ deliveryMethod: 'LINK' });
    expect(regen.status).toBe(200);
    expect(inviteEmailSpy).not.toHaveBeenCalled();
    const newToken = tokenFrom(regen.body.invitationLink);
    expect(newToken).not.toBe(oldToken);
    expect((await request(testApp).get(`/api/auth/invitations/validate?token=${oldToken}`)).body.isValid).toBe(false);
    expect((await request(testApp).get(`/api/auth/invitations/validate?token=${newToken}`)).body.isValid).toBe(true);

    const revoke = await request(testApp).post(`/api/admin/invitations/${res.body.invitation.id}/revoke`).set('Cookie', [adminCookie]);
    expect(revoke.body.invitation.status).toBe('REVOKED');
    const validate = await request(testApp).get(`/api/auth/invitations/validate?token=${newToken}`);
    expect(validate.body).toMatchObject({ isValid: false, reason: 'REVOKED' });

    // A revoked invitation can be re-issued by email (existing resend behaviour)
    const resend = await request(testApp).post(`/api/admin/invitations/${res.body.invitation.id}/resend`).set('Cookie', [adminCookie]);
    expect(resend.body.invitation.deliveryMethod).toBe('EMAIL');
    expect(resend.body.invitation.status).toBe('PENDING');
    expect(inviteEmailSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects an unknown delivery method', async () => {
    const res = await request(testApp).post('/api/admin/invitations').set('Cookie', [adminCookie])
      .send(payload('badmethod', { deliveryMethod: 'SMS' }));
    expect(res.status).toBe(400);
  });

  // ── HR Officer flows ──────────────────────────────────────────────────────
  it('HR: creates a link invitation without email, and revokes/regenerates per employee', async () => {
    const res = await request(testApp).post('/api/hr/invitations').set('Cookie', [hrCookie])
      .send(payload('hrlink', { deliveryMethod: 'LINK' }));
    expect(res.status).toBe(201);
    expect(res.body.invitation.deliveryMethod).toBe('LINK');
    expect(inviteEmailSpy).not.toHaveBeenCalled();

    const emp = await prisma.hREmployee.findFirst({ where: { email: `hrlink${DOMAIN}` } });
    expect(emp).not.toBeNull();

    const revoke = await request(testApp).post(`/api/hr/employees/${emp!.id}/revoke-invite`).set('Cookie', [hrCookie]);
    expect(revoke.status).toBe(200);
    expect((await request(testApp).get(`/api/auth/invitations/validate?token=${tokenFrom(res.body.invitationLink)}`)).body.reason).toBe('REVOKED');

    const activationSpy = jest.spyOn(ConsoleEmailProvider.prototype, 'sendAccountActivationEmail');
    const regen = await request(testApp).post(`/api/hr/employees/${emp!.id}/resend-invite`).set('Cookie', [hrCookie])
      .send({ deliveryMethod: 'LINK' });
    expect(regen.status).toBe(200);
    expect(activationSpy).not.toHaveBeenCalled();
    expect((await request(testApp).get(`/api/auth/invitations/validate?token=${tokenFrom(regen.body.activationLink)}`)).body.isValid).toBe(true);
  });
});
