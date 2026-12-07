import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { getEmailProvider } from '../lib/providers';
import { Role, AccountStatus, AuditAction, StaffInvitation, InvitationDeliveryMethod } from '@prisma/client';
import { STAFF_ROLES } from '../types/auth';
import { sendVerificationCode } from './verification';

const PASSWORD_BCRYPT_ROUNDS = 12;
const DEFAULT_INVITATION_LIFETIME_HOURS = 48;

/**
 * Invitation lifetime in hours. Configurable via STAFF_INVITATION_EXPIRY_HOURS;
 * falls back to 48h when unset or invalid. Read on every call so a config
 * change applies to the next invitation without code changes.
 */
export function getInvitationLifetimeHours(): number {
  const configured = Number(process.env.STAFF_INVITATION_EXPIRY_HOURS);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_INVITATION_LIFETIME_HOURS;
}

/** @deprecated Snapshot taken at startup — prefer getInvitationLifetimeHours(). */
export const INVITATION_LIFETIME_HOURS = getInvitationLifetimeHours();

export { InvitationDeliveryMethod };

export interface CreateInvitationInput {
  employeeCode?:     string;
  fullName:          string;
  email:             string;
  phone:             string;
  role:              Role;
  departmentId:      string;
  positionTitle?:    string;
  gender:            'MALE' | 'FEMALE';
  employmentType:    'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
  basicSalary:       number;
  hireDate?:         string;
  education?:        string;
  experienceYears?:  number;
  bankAccount?:      string;
  emergencyName?:    string;
  emergencyPhone?:   string;
  emergencyRelation?: string;
  // Optional legacy fields
  employeeId?:       string;
  specialization?:   string;
}

export interface ListInvitationsParams {
  page?:         number;
  limit?:        number;
  search?:       string;
  role?:         Role;
  departmentId?: string;
  status?:       'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function getAppBaseUrl(): string {
  return process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001';
}

/**
 * Issues a fresh single-use invitation token. Only the SHA-256 hash is stored;
 * the raw token exists solely inside the link handed back to the inviter.
 */
export function issueInvitationToken() {
  const rawToken      = crypto.randomBytes(32).toString('hex');
  const lifetimeHours = getInvitationLifetimeHours();
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + lifetimeHours * 3600 * 1000),
    lifetimeHours,
  };
}

export function buildInvitationLink(rawToken: string, path = '/accept-invitation'): string {
  return `${getAppBaseUrl()}${path}?token=${rawToken}`;
}

/**
 * Emails the invitation for EMAIL delivery; LINK delivery sends nothing
 * (the inviter copies the link) and returns null.
 */
async function deliverInvitation(
  deliveryMethod: InvitationDeliveryMethod,
  email: string,
  details: { fullName: string; role: Role; departmentName: string; invitationLink: string; expiresInHours: number },
) {
  if (deliveryMethod === InvitationDeliveryMethod.LINK) return null;
  return getEmailProvider().sendStaffInvitationEmail(email, details);
}

function mailerLogLine(emailRes: { success: boolean; error?: string } | null): string {
  if (!emailRes) return 'SKIPPED (link copied by inviter)';
  return emailRes.success ? 'SENT SUCCESSFUL' : 'WARNING: ' + emailRes.error;
}

async function writeAuditLog(
  action: AuditAction,
  actorUserId: string | null,
  ipAddress: string | null = null,
  metadata?: Record<string, unknown>
) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        userId:    actorUserId ?? undefined,
        ipAddress: ipAddress ?? undefined,
        metadata:  metadata ? JSON.stringify(metadata) : undefined,
      },
    });
  } catch (err) {
    console.error('Failed to write invitation audit log:', err);
  }
}

/**
 * Validates whether callerRole is permitted to invite targetRole.
 */
export function validateRolePermission(callerRole: Role, targetRole: Role): void {
  if (!STAFF_ROLES.includes(targetRole)) {
    throw new Error(`Role ${targetRole} is not a valid staff role for invitations.`);
  }

  if (callerRole === Role.SUPER_ADMIN) {
    return; // Super Admin can invite any staff role
  }

  if (callerRole === Role.ADMIN) {
    if (targetRole === Role.SUPER_ADMIN || targetRole === Role.ADMIN) {
      throw new Error('Administrators cannot invite Super Admins or other Administrators.');
    }
    return;
  }

  throw new Error('Only Administrators and Super Administrators can send staff invitations.');
}

/**
 * Computes dynamic display status for an invitation record.
 */
export function computeInvitationStatus(inv: {
  acceptedAt: Date | null;
  revokedAt:  Date | null;
  expiresAt:  Date;
}): 'ACCEPTED' | 'REVOKED' | 'EXPIRED' | 'PENDING' {
  if (inv.acceptedAt) return 'ACCEPTED';
  if (inv.revokedAt)  return 'REVOKED';
  if (inv.expiresAt <= new Date()) return 'EXPIRED';
  return 'PENDING';
}

/**
 * Admin creates and sends a staff invitation.
 */
export async function createStaffInvitation(
  input: CreateInvitationInput,
  callerId: string,
  callerRole: Role,
  ipAddress: string | null = null,
  deliveryMethod: InvitationDeliveryMethod = InvitationDeliveryMethod.EMAIL,
) {
  // 1. Authorize role permission
  validateRolePermission(callerRole, input.role);

  // 2. Normalize email
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('A valid official email address is required.');
  }

  // 3. Verify Department (now required for all staff)
  const isAcademicRole = input.role === Role.INSTRUCTOR || input.role === Role.DEPARTMENT_HEAD;
  
  const dept = await prisma.department.findUnique({
    where: { id: input.departmentId },
    select: { id: true, name: true, isActive: true, parentId: true },
  });
  
  if (!dept) throw new Error('Department not found.');
  if (!dept.isActive) throw new Error('Cannot send invitation for an inactive department.');
  
  // BUSINESS RULE: Instructors and Department Heads must be assigned to PARENT departments only
  if (isAcademicRole && dept.parentId !== null) {
    throw new Error('Instructors and Department Heads must be assigned to parent academic departments only, not TVET/Short Program subdivisions.');
  }
  
  const resolvedDeptId = dept.id;
  const resolvedDeptName = dept.name;

  // 4. Check existing account in User table
  const existingUser = await prisma.user.findFirst({
    where: { email: normalizedEmail },
    select: { id: true, status: true, role: true },
  });

  if (existingUser) {
    if (existingUser.status === AccountStatus.DEACTIVATED) {
      throw new Error('An account associated with this email is deactivated. Please contact support or reactivate the existing user.');
    }
    if (existingUser.status === AccountStatus.SUSPENDED) {
      throw new Error('An account associated with this email is suspended.');
    }
    throw new Error('An account with this email address already exists.');
  }

  // 5. Invalidate/revoke any previous pending invitations for this email
  await prisma.staffInvitation.updateMany({
    where: {
      email:      normalizedEmail,
      acceptedAt: null,
      revokedAt:  null,
    },
    data: { revokedAt: new Date() },
  });

  // 6. Generate cryptographically random token & hash
  const { rawToken, tokenHash, expiresAt, lifetimeHours } = issueInvitationToken();

  // 7. Store invitation record
  const invitation = await prisma.staffInvitation.create({
    data: {
      email:           normalizedEmail,
      fullName:        input.fullName.trim(),
      role:            input.role,
      departmentId:    resolvedDeptId,
      positionTitle:   input.positionTitle?.trim() || 'Staff Member',
      employeeId:      input.employeeCode?.trim() || null,  // Store the employee code if provided
      phone:           input.phone.trim(),
      specialization:  input.specialization?.trim() ?? null,
      deliveryMethod,
      tokenHash,
      expiresAt,
      invitedByUserId: callerId,
    },
    include: {
      department: { select: { id: true, name: true, code: true } },
      invitedByUser: { select: { id: true, fullName: true, email: true } },
    },
  });

  // 8. Construct link & deliver (email only for EMAIL delivery)
  const invitationLink = buildInvitationLink(rawToken);
  const emailRes = await deliverInvitation(deliveryMethod, normalizedEmail, {
    fullName:       invitation.fullName,
    role:           invitation.role,
    departmentName: resolvedDeptName,
    invitationLink,
    expiresInHours: lifetimeHours,
  });

  console.log(`
┌─────────────────────────────────────────────────────────────────────────────┐
│ ✉️  STAFF INVITATION CREATED (${normalizedEmail})
├─────────────────────────────────────────────────────────────────────────────┤
│ Recipient: ${invitation.fullName} <${normalizedEmail}>
│ Role:      ${invitation.role}
│ Department:${resolvedDeptName}
│ Link:      ${invitationLink}
│ Mailer:    ${mailerLogLine(emailRes)}
└─────────────────────────────────────────────────────────────────────────────┘
`);

  if (emailRes && !emailRes.success) {
    console.warn(`[StaffInvitation] Email provider warning for ${normalizedEmail}: ${emailRes.error}`);
  }

  // 9. Write audit log
  await writeAuditLog(AuditAction.STAFF_INVITATION_CREATED, callerId, ipAddress, {
    invitationId: invitation.id,
    invitedEmail: normalizedEmail,
    assignedRole: invitation.role,
    departmentId: resolvedDeptId,
    deliveryMethod,
  });

  // 10. Automatically create or update HREmployee record so the invited staff member appears in HR directory
  try {
    let targetDeptId: string | null = null;
    if (resolvedDeptId) {
      const dept = await prisma.department.findUnique({
        where: { id: resolvedDeptId },
        select: { id: true },
      });
      if (dept) targetDeptId = dept.id;
    }
    if (!targetDeptId && resolvedDeptName) {
      const dept = await prisma.department.findFirst({
        where: { name: { equals: resolvedDeptName, mode: 'insensitive' } },
        select: { id: true },
      });
      if (dept) targetDeptId = dept.id;
    }
    if (!targetDeptId) {
      const fallbackDept = await prisma.department.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (fallbackDept) targetDeptId = fallbackDept.id;
    }

    const existingHREmployee = await prisma.hREmployee.findFirst({
      where: { email: normalizedEmail },
    });

    const roleTitles: Record<string, string> = {
      INSTRUCTOR:      'Instructor',
      DEPARTMENT_HEAD: 'Department Head',
      REGISTRAR:       'Registrar',
      FINANCE_OFFICER: 'Finance Officer',
      HR_OFFICER:      'HR Officer',
    };
    const defaultPosition = roleTitles[input.role] ?? 'Staff Member';

    if (!existingHREmployee) {
      if (!targetDeptId) {
        console.warn(`[StaffInvitation] No active department found for ${normalizedEmail}. Skipping HREmployee creation.`);
      } else {
        // Auto-generate employee code if not provided
        let empCode = input.employeeCode?.trim() || '';
        
        // If no code provided or empty, generate one
        if (!empCode) {
          empCode = `HC-${Math.floor(10000 + Math.random() * 90000)}`;
        }
        
        // Check for conflicts and regenerate if needed
        let codeConflict = await prisma.hREmployee.findUnique({ where: { employeeCode: empCode }, select: { id: true } });
        while (codeConflict) {
          empCode = `HC-${Math.floor(10000 + Math.random() * 90000)}`;
          codeConflict = await prisma.hREmployee.findUnique({ where: { employeeCode: empCode }, select: { id: true } });
        }

        await prisma.hREmployee.create({
          data: {
            employeeCode:     empCode,
            fullName:         input.fullName.trim(),
            email:            normalizedEmail,
            phone:            input.phone.trim(),
            departmentId:     targetDeptId,
            position:         input.positionTitle?.trim() || defaultPosition,
            systemRole:       input.role,
            employmentType:   input.employmentType,
            contractStatus:   'PROBATION',
            status:           'PENDING',
            hireDate:         input.hireDate ? new Date(input.hireDate) : new Date(),
            gender:           input.gender,
            basicSalary:      input.basicSalary,
            education:        input.education?.trim() || null,
            experienceYears:  input.experienceYears || 0,
            bankAccount:      input.bankAccount?.trim() || null,
            emergencyName:    input.emergencyName?.trim() || null,
            emergencyPhone:   input.emergencyPhone?.trim() || null,
            emergencyRelation: input.emergencyRelation?.trim() || null,
            isActive:         true,
          },
        });
      }
    } else if (existingHREmployee) {
      await prisma.hREmployee.update({
        where: { id: existingHREmployee.id },
        data: {
          systemRole:        input.role,
          ...(input.employeeCode?.trim() && { employeeCode: input.employeeCode.trim() }),
          position:          input.positionTitle?.trim() || defaultPosition,
          phone:             input.phone.trim(),
          gender:            input.gender,
          employmentType:    input.employmentType,
          basicSalary:       input.basicSalary,
          hireDate:          input.hireDate ? new Date(input.hireDate) : undefined,
          education:         input.education?.trim() || null,
          experienceYears:   input.experienceYears || 0,
          bankAccount:       input.bankAccount?.trim() || null,
          emergencyName:     input.emergencyName?.trim() || null,
          emergencyPhone:    input.emergencyPhone?.trim() || null,
          emergencyRelation: input.emergencyRelation?.trim() || null,
          ...(targetDeptId ? { departmentId: targetDeptId } : {}),
        },
      });
    }
  } catch (hrErr) {
    console.error('[StaffInvitation] ERROR creating/updating HREmployee for invitation:', hrErr);
    console.error('[StaffInvitation] Invitation was created but HREmployee failed. Manual intervention may be required.');
  }

  return {
    invitation: {
      ...invitation,
      status: computeInvitationStatus(invitation),
    },
    rawToken,
    invitationLink,
    emailResult: emailRes,
  };
}

/**
 * Public token validation for invitation acceptance page.
 */
export async function validateInvitationToken(rawToken: string) {
  if (!rawToken || typeof rawToken !== 'string') {
    return { isValid: false, reason: 'INVALID_TOKEN' };
  }

  const tokenHash = hashToken(rawToken);
  const inv = await prisma.staffInvitation.findUnique({
    where: { tokenHash },
    include: {
      department: { select: { id: true, name: true, code: true } },
    },
  });

  if (!inv) {
    return { isValid: false, reason: 'INVALID_TOKEN' };
  }

  if (inv.acceptedAt) {
    return { isValid: false, reason: 'ALREADY_ACCEPTED', fullName: inv.fullName, email: inv.email };
  }

  if (inv.revokedAt) {
    return { isValid: false, reason: 'REVOKED', fullName: inv.fullName, email: inv.email };
  }

  if (inv.expiresAt <= new Date()) {
    return { isValid: false, reason: 'EXPIRED', fullName: inv.fullName, email: inv.email };
  }

  return {
    isValid:        true,
    id:             inv.id,
    fullName:       inv.fullName,
    email:          inv.email,
    role:           inv.role,
    departmentId:   inv.departmentId,
    departmentName: inv.department?.name ?? null,
    departmentCode: inv.department?.code ?? null,
    expiresAt:      inv.expiresAt,
    deliveryMethod: inv.deliveryMethod,
  };
}

/**
 * Accepts an invitation, creates User + Staff Record in a single transaction, and sets status to accepted.
 */
export async function acceptStaffInvitation(
  rawToken: string,
  password: string,
  ipAddress: string | null = null
) {
  if (!rawToken || typeof rawToken !== 'string') {
    throw new Error('Invitation token is required.');
  }

  if (!password || password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('Password must contain at least one letter and one number.');
  }

  const tokenHash = hashToken(rawToken);

  const user = await prisma.$transaction(async (tx) => {
    // 1. Lock and load invitation
    const inv = await tx.staffInvitation.findUnique({
      where: { tokenHash },
      include: { department: true },
    });

    if (!inv) throw new Error('Invalid or non-existent invitation token.');
    if (inv.acceptedAt) throw new Error('This invitation has already been accepted.');
    if (inv.revokedAt) throw new Error('This invitation has been revoked by an administrator.');
    if (inv.expiresAt <= new Date()) throw new Error('This invitation link has expired.');

    // 2. Recheck existing email uniqueness inside transaction
    const existingUser = await tx.user.findFirst({
      where: { email: inv.email },
      select: { id: true },
    });
    if (existingUser) {
      throw new Error('An account with this email address already exists.');
    }

    // 2b. Check if phone number is already taken (if provided)
    if (inv.phone) {
      const existingPhone = await tx.user.findFirst({
        where: { phone: inv.phone },
        select: { id: true, email: true },
      });
      if (existingPhone) {
        throw new Error('This phone number is already registered to another account. Please contact HR to update your phone number.');
      }
    }

    // 3. Hash password securely
    const passwordHash = await bcrypt.hash(password, PASSWORD_BCRYPT_ROUNDS);

    // A copied link proves possession of the link, not of the mailbox, so
    // LINK invitees must still verify their assigned email before signing in.
    const requiresEmailVerification = inv.deliveryMethod === InvitationDeliveryMethod.LINK;

    // 4. Create User
    const user = await tx.user.create({
      data: {
        fullName:            inv.fullName,
        email:               inv.email,
        phone:               inv.phone ?? null,
        passwordHash,
        role:                inv.role,
        status:              requiresEmailVerification ? AccountStatus.PENDING_VERIFICATION : AccountStatus.ACTIVE,
        emailVerified:       !requiresEmailVerification,
        phoneVerified:       !!inv.phone,
        profileCompleted:    true,
        profileCompletion:   100,
        failedLoginAttempts: 0,
      },
    });

    // 5. Create Staff Record according to assigned role
    const generatedEmpId = inv.employeeId?.trim() || `EMP-${Math.floor(10000 + Math.random() * 90000)}`;

    if (inv.role === Role.INSTRUCTOR) {
      if (!inv.departmentId) {
        throw new Error('Department is required for Instructor account activation.');
      }
      await tx.instructorRecord.create({
        data: {
          userId:         user.id,
          employeeId:     generatedEmpId,
          title:          inv.positionTitle?.trim() ?? 'Instructor',
          specialization: inv.specialization?.trim() ?? null,
          departmentId:   inv.departmentId,
          isActive:       true,
        },
      });
    } else if (inv.role === Role.DEPARTMENT_HEAD) {
      if (!inv.departmentId) {
        throw new Error('Department is required for Department Head account activation.');
      }
      await tx.departmentHeadRecord.create({
        data: {
          userId:       user.id,
          employeeId:   generatedEmpId,
          title:        inv.positionTitle?.trim() ?? 'Department Head',
          departmentId: inv.departmentId,
          isActive:     true,
        },
      });
    }

    // Connect HREmployee record if registered via HR, or create one if it doesn't exist
    const existingHREmployee = await tx.hREmployee.findFirst({
      where: { email: inv.email },
    });

    if (existingHREmployee) {
      // Link existing HR record to the new user and set status to ACTIVE
      await tx.hREmployee.update({
        where: { id: existingHREmployee.id },
        data: { 
          userId: user.id,
          status: 'ACTIVE', // Activate when they accept invitation
          systemRole: inv.role, // Sync role from invitation
        },
      });
    } else if (inv.departmentId) {
      // Create new HR Employee record for this staff member (only if department is assigned)
      let targetDeptId: string | null = null;
      if (inv.departmentId) {
        const dept = await tx.department.findUnique({
          where: { id: inv.departmentId },
          select: { id: true },
        });
        if (dept) targetDeptId = dept.id;
      }
      if (!targetDeptId && inv.department?.name) {
        const dept = await tx.department.findFirst({
          where: { name: { equals: inv.department.name, mode: 'insensitive' } },
          select: { id: true },
        });
        if (dept) targetDeptId = dept.id;
      }
      if (!targetDeptId) {
        const fallback = await tx.department.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (fallback) targetDeptId = fallback.id;
      }

      if (targetDeptId) {
        await tx.hREmployee.create({
          data: {
            userId:         user.id,
            employeeCode:   generatedEmpId,
            fullName:       inv.fullName,
            email:          inv.email,
            phone:          inv.phone ?? null,
            position:       inv.positionTitle?.trim() ?? 'Staff Member',
            departmentId:   targetDeptId,
            systemRole:     inv.role,
            employmentType: 'FULL_TIME',
            contractStatus: 'PROBATION',
            status:         'ACTIVE', // Active because they just completed activation
            hireDate:       new Date(),
            gender:         'MALE', // Default, can be updated later by HR
          },
        });
      }
    }

    // 6. Update invitation to accepted state
    await tx.staffInvitation.update({
      where: { id: inv.id },
      data: {
        acceptedAt:       new Date(),
        acceptedByUserId: user.id,
      },
    });

    // 7. Audit log
    await tx.auditLog.create({
      data: {
        action:    AuditAction.STAFF_INVITATION_ACCEPTED,
        userId:    user.id,
        ipAddress: ipAddress ?? undefined,
        metadata:  JSON.stringify({ invitationId: inv.id, role: user.role, deliveryMethod: inv.deliveryMethod }),
      },
    });

    return user;
  });

  // Send the email verification link outside the transaction (network I/O).
  if (user.status === AccountStatus.PENDING_VERIFICATION && !user.emailVerified) {
    const sent = await sendVerificationCode(user.id, 'email');
    if (!sent.ok) {
      console.warn(`[StaffInvitation] Could not send verification email to ${user.email}: ${sent.message}`);
    }
  }

  return user;
}

/** True when a user accepted a LINK invitation and has not yet verified their email. */
export async function requiresInvitationEmailVerification(user: {
  id: string; status: AccountStatus; emailVerified: boolean;
}): Promise<boolean> {
  if (user.emailVerified || user.status !== AccountStatus.PENDING_VERIFICATION) return false;
  const linkInvitation = await prisma.staffInvitation.findFirst({
    where:  { acceptedByUserId: user.id, deliveryMethod: InvitationDeliveryMethod.LINK },
    select: { id: true },
  });
  return !!linkInvitation;
}

/**
 * Lists staff invitations with server-side pagination & filtering.
 */
export async function listStaffInvitations(params: ListInvitationsParams) {
  const page  = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.limit ?? 10));
  const skip  = (page - 1) * limit;

  const where: any = {};

  if (params.search) {
    const q = params.search.trim();
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { email:    { contains: q, mode: 'insensitive' } },
      { phone:    { contains: q, mode: 'insensitive' } },
    ];
  }

  if (params.role) {
    where.role = params.role;
  }

  if (params.departmentId) {
    where.departmentId = params.departmentId;
  }

  const now = new Date();
  if (params.status === 'ACCEPTED') {
    where.acceptedAt = { not: null };
  } else if (params.status === 'REVOKED') {
    where.acceptedAt = null;
    where.revokedAt  = { not: null };
  } else if (params.status === 'EXPIRED') {
    where.acceptedAt = null;
    where.revokedAt  = null;
    where.expiresAt  = { lte: now };
  } else if (params.status === 'PENDING') {
    where.acceptedAt = null;
    where.revokedAt  = null;
    where.expiresAt  = { gt: now };
  }

  const [total, items] = await Promise.all([
    prisma.staffInvitation.count({ where }),
    prisma.staffInvitation.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        department: { select: { id: true, name: true, code: true } },
        invitedByUser: { select: { id: true, fullName: true, email: true } },
        acceptedByUser: { select: { id: true, fullName: true, email: true } },
      },
    }),
  ]);

  const invitations = items.map(inv => ({
    ...inv,
    status: computeInvitationStatus(inv),
  }));

  return {
    invitations,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Regenerates an invitation with a fresh token (the old link stops working).
 * EMAIL delivery re-sends the email; LINK delivery only returns the new link.
 */
export async function resendStaffInvitation(
  invitationId: string,
  callerId: string,
  callerRole: Role,
  ipAddress: string | null = null,
  deliveryMethod: InvitationDeliveryMethod = InvitationDeliveryMethod.EMAIL,
) {
  const inv = await prisma.staffInvitation.findUnique({
    where: { id: invitationId },
    include: { department: true },
  });

  if (!inv) throw new Error('Invitation not found.');
  if (inv.acceptedAt) throw new Error('Cannot resend an invitation that has already been accepted.');

  validateRolePermission(callerRole, inv.role);

  // Generate new token & hash
  const { rawToken, tokenHash, expiresAt, lifetimeHours } = issueInvitationToken();

  const updated = await prisma.staffInvitation.update({
    where: { id: invitationId },
    data: {
      tokenHash,
      expiresAt,
      revokedAt: null,
      deliveryMethod,
    },
    include: {
      department: { select: { id: true, name: true, code: true } },
      invitedByUser: { select: { id: true, fullName: true, email: true } },
    },
  });

  const invitationLink = buildInvitationLink(rawToken);
  const deptDisplayName = inv.department?.name ?? 'Institutional Staff';
  const emailRes = await deliverInvitation(deliveryMethod, inv.email, {
    fullName:       inv.fullName,
    role:           inv.role,
    departmentName: deptDisplayName,
    invitationLink,
    expiresInHours: lifetimeHours,
  });

  console.log(`
┌─────────────────────────────────────────────────────────────────────────────┐
│ ✉️  STAFF INVITATION REGENERATED (${inv.email})
├─────────────────────────────────────────────────────────────────────────────┤
│ Recipient: ${inv.fullName} <${inv.email}>
│ Role:      ${inv.role}
│ Department:${deptDisplayName}
│ Link:      ${invitationLink}
│ Mailer:    ${mailerLogLine(emailRes)}
└─────────────────────────────────────────────────────────────────────────────┘
`);

  await writeAuditLog(AuditAction.STAFF_INVITATION_RESENT, callerId, ipAddress, {
    invitationId: inv.id,
    email:        inv.email,
    deliveryMethod,
  });

  return {
    invitation: {
      ...updated,
      status: computeInvitationStatus(updated),
    },
    rawToken,
    invitationLink,
    emailResult: emailRes,
  };
}

/**
 * Revokes a pending staff invitation.
 */
export async function revokeStaffInvitation(
  invitationId: string,
  callerId: string,
  callerRole: Role,
  ipAddress: string | null = null
) {
  const inv = await prisma.staffInvitation.findUnique({
    where: { id: invitationId },
  });

  if (!inv) throw new Error('Invitation not found.');
  if (inv.acceptedAt) throw new Error('Cannot revoke an invitation that has already been accepted.');

  validateRolePermission(callerRole, inv.role);

  const updated = await prisma.staffInvitation.update({
    where: { id: invitationId },
    data: { revokedAt: new Date() },
    include: {
      department: { select: { id: true, name: true, code: true } },
    },
  });

  await writeAuditLog(AuditAction.STAFF_INVITATION_REVOKED, callerId, ipAddress, {
    invitationId: inv.id,
    email:        inv.email,
  });

  return {
    ...updated,
    status: computeInvitationStatus(updated),
  };
}

export interface UpdateInvitationInput {
  fullName?:       string;
  email?:          string;
  role?:           Role;
  departmentId?:   string | null;
  positionTitle?:  string;
  employeeId?:     string;
  phone?:          string;
  specialization?: string;
}

/**
 * Updates a pending or expired staff invitation (e.g. correcting email, role, or department) and sends a fresh email.
 */
export async function updateStaffInvitation(
  invitationId: string,
  input: UpdateInvitationInput,
  callerId: string,
  callerRole: Role,
  ipAddress: string | null = null
) {
  const inv = await prisma.staffInvitation.findUnique({
    where: { id: invitationId },
    include: { department: true },
  });

  if (!inv) throw new Error('Invitation not found.');
  if (inv.acceptedAt) throw new Error('Cannot edit an invitation that has already been accepted.');

  const targetRole = input.role ?? inv.role;
  validateRolePermission(callerRole, targetRole);

  let newEmail = inv.email;
  if (input.email && input.email.trim().toLowerCase() !== inv.email) {
    newEmail = input.email.trim().toLowerCase();
    if (!newEmail.includes('@')) throw new Error('A valid official email address is required.');

    // Check existing account in User table
    const existingUser = await prisma.user.findFirst({
      where: { email: newEmail },
      select: { id: true, status: true },
    });
    if (existingUser) {
      throw new Error('An account with this new email address already exists.');
    }
  }

  let deptId: string | null = inv.departmentId;
  let deptName = inv.department?.name ?? 'Institutional Staff';
  if (input.departmentId !== undefined) {
    if (input.departmentId) {
      const dept = await prisma.department.findUnique({
        where: { id: input.departmentId },
        select: { id: true, name: true, isActive: true, parentId: true },
      });
      if (!dept) throw new Error('Department not found.');
      if (!dept.isActive) throw new Error('Cannot assign an inactive department.');
      
      // BUSINESS RULE: For academic roles, department must be a parent (parentId = null)
      const isAcademicRole = targetRole === Role.INSTRUCTOR || targetRole === Role.DEPARTMENT_HEAD;
      if (isAcademicRole && dept.parentId !== null) {
        throw new Error('Instructors and Department Heads must be assigned to parent academic departments only, not TVET/Short Program subdivisions.');
      }
      
      deptId = dept.id;
      deptName = dept.name;
    } else {
      deptId = null;
      deptName = 'Institutional Staff';
    }
  }

  // Issue a fresh secure token & reset the expiry timer
  const { rawToken, tokenHash, expiresAt, lifetimeHours } = issueInvitationToken();

  const updated = await prisma.staffInvitation.update({
    where: { id: invitationId },
    data: {
      fullName:       input.fullName?.trim() ?? inv.fullName,
      email:          newEmail,
      role:           targetRole,
      departmentId:   deptId,
      positionTitle:  input.positionTitle !== undefined ? (input.positionTitle?.trim() ?? null) : inv.positionTitle,
      employeeId:     input.employeeId !== undefined ? (input.employeeId?.trim() ?? null) : inv.employeeId,
      phone:          input.phone !== undefined ? (input.phone?.trim() ?? null) : inv.phone,
      specialization: input.specialization !== undefined ? (input.specialization?.trim() ?? null) : inv.specialization,
      tokenHash,
      expiresAt,
      revokedAt:      null,
      deliveryMethod: InvitationDeliveryMethod.EMAIL, // edit & re-invite always emails
    },
    include: {
      department: { select: { id: true, name: true, code: true } },
      invitedByUser: { select: { id: true, fullName: true, email: true } },
    },
  });

  const invitationLink = buildInvitationLink(rawToken);
  const emailRes = await getEmailProvider().sendStaffInvitationEmail(updated.email, {
    fullName:       updated.fullName,
    role:           updated.role,
    departmentName: deptName,
    invitationLink,
    expiresInHours: lifetimeHours,
  });

  console.log(`
┌─────────────────────────────────────────────────────────────────────────────┐
│ ✉️  STAFF INVITATION UPDATED & RE-SENT (${updated.email})
├─────────────────────────────────────────────────────────────────────────────┤
│ Recipient: ${updated.fullName} <${updated.email}>
│ Role:      ${updated.role}
│ Department:${deptName}
│ Link:      ${invitationLink}
│ Mailer:    ${emailRes.success ? 'SENT SUCCESSFUL' : 'WARNING: ' + emailRes.error}
└─────────────────────────────────────────────────────────────────────────────┘
`);

  await writeAuditLog(AuditAction.STAFF_INVITATION_RESENT, callerId, ipAddress, {
    event:        'staff_invitation_updated_and_resent',
    invitationId: updated.id,
    updatedEmail: updated.email,
  });

  return {
    invitation: {
      ...updated,
      status: computeInvitationStatus(updated),
    },
    rawToken,
    invitationLink,
    emailResult: emailRes,
  };
}
