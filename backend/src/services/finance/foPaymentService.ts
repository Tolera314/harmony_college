import { prisma }              from '../../lib/prisma';
import { createNotification } from '../notificationService';

const PROFILE_SELECT = {
  userId: true,
  registrationFeePaid: true,
  registrationFeePaidAt: true,
  departmentSelected: true,
  paymentVerifiedByFinance: true,
  paymentVerifiedAt: true,
  paymentVerifiedByUserId: true,
  selectedDepartmentId: true,
  createdAt: true,
  user: {
    select: {
      id: true, fullName: true, email: true, phone: true, createdAt: true,
      application: {
        select: {
          registrationScreenshotUrl: true,
          screenshotUploadedAt:      true,
          onboardingStatus:          true,
          program:                   true,
        },
      },
    },
  },
  selectedDepartment: {
    select: { id: true, name: true, code: true },
  },
} as const;

/**
 * Students who have paid (or uploaded payment evidence) but whose registration
 * fee the Finance Officer has not verified yet. Shared with the Registrar's
 * "Awaiting Finance" view so both roles see the same set.
 */
export function awaitingFinanceVerificationWhere() {
  return {
    paymentVerifiedByFinance: false,
    OR: [
      { registrationFeePaid: true },
      { user: { application: { registrationScreenshotUrl: { not: null } } } },
    ],
  };
}

export async function getPendingRegistrationPayments(query: Record<string, string | undefined>) {
  const page = Math.max(1, parseInt(query.page ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10) || 20));
  const skip = (page - 1) * limit;
  const search = typeof query.search === 'string' ? query.search : undefined;

  const where: any = awaitingFinanceVerificationWhere();
  if (query.programType) {
    where.programType = query.programType;
  }
  if (search) {
    where.user = {
      ...where.user,
      OR: [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ],
    };
  }

  const [total, profiles] = await Promise.all([
    prisma.studentProfile.count({ where }),
    prisma.studentProfile.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: PROFILE_SELECT,
    }),
  ]);

  return { total, page, limit, totalPages: Math.ceil(total / limit), payments: profiles };
}

export async function getVerifiedRegistrationPayments(query: Record<string, string | undefined>) {
  const page = Math.max(1, parseInt(query.page ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10) || 20));
  const skip = (page - 1) * limit;
  const search = typeof query.search === 'string' ? query.search : undefined;

  const where: any = { paymentVerifiedByFinance: true };
  if (query.programType) {
    where.programType = query.programType;
  }
  if (search) {
    where.user = {
      OR: [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ],
    };
  }

  const [total, profiles] = await Promise.all([
    prisma.studentProfile.count({ where }),
    prisma.studentProfile.findMany({
      where,
      skip,
      take: limit,
      orderBy: { paymentVerifiedAt: 'desc' },
      select: PROFILE_SELECT,
    }),
  ]);

  return { total, page, limit, totalPages: Math.ceil(total / limit), payments: profiles };
}

export async function verifyRegistrationPayment(userId: string, verifierUserId: string) {
  let profile = await prisma.studentProfile.findUnique({ 
    where: { userId },
    include: { user: { select: { application: { select: { registrationScreenshotUrl: true } } } } },
  });
  if (!profile) {
    profile = await prisma.studentProfile.create({
      data: {
        userId,
        registrationFeePaid: true,
        registrationFeePaidAt: new Date(),
        paymentVerifiedByFinance: false,
      },
      include: { user: { select: { application: { select: { registrationScreenshotUrl: true } } } } },
    });
  }
  if (profile.paymentVerifiedByFinance) throw new Error('Payment is already verified.');

  // Check if a financial transaction already exists for THIS user's registration fee
  const existingRegistrationPayment = await prisma.registrationFeePayment.findUnique({
    where: { userId },
    include: {
      transaction: true,
    },
  });

  if (existingRegistrationPayment?.transaction && existingRegistrationPayment.transaction.status === 'POSTED') {
    throw new Error('Registration fee payment already verified. Financial transaction exists.');
  }

  // Create RegistrationFeePayment record + FinancialTransaction in atomic transaction
  const result = await prisma.$transaction(async (tx) => {
    // 1. Create or update RegistrationFeePayment
    const registrationFee = await tx.registrationFeePayment.upsert({
      where: { userId },
      update: {
        verifiedByUserId: verifierUserId,
        verifiedAt: new Date(),
        status: 'VERIFIED',
      },
      create: {
        userId,
        amount: 500, // Standard registration fee amount (ETB)
        paymentDate: profile.registrationFeePaidAt ?? new Date(),
        paymentMethod: 'Bank Transfer', // Default assumption
        evidenceUrl: profile.user?.application?.registrationScreenshotUrl ?? null,
        verifiedByUserId: verifierUserId,
        verifiedAt: new Date(),
        status: 'VERIFIED',
      },
    });

    // 2. Create FinancialTransaction for registration fee
    const transaction = await tx.financialTransaction.create({
      data: {
        type: 'REGISTRATION',
        amount: -registrationFee.amount, // negative = revenue to college
        description: 'Registration fee payment',
        category: 'Registration Fee',
        financialCategory: 'REGISTRATION_FEE',
        programType: (profile.programType as 'TVET' | 'SHORT_PROGRAM' | null) ?? null,
        registrationFeePaymentId: registrationFee.id,
        receiptId: `REG-${userId.substring(0, 8).toUpperCase()}`,
        referenceId: registrationFee.referenceNumber ?? null,
        status: 'POSTED',
      },
    });

    // 3. Update StudentProfile with verification and link to RegistrationFeePayment
    const updated = await tx.studentProfile.update({
      where: { userId },
      data: {
        registrationFeePaid: true,
        registrationFeePaidAt: profile.registrationFeePaidAt ?? new Date(),
        paymentVerifiedByFinance: true,
        paymentVerifiedAt: new Date(),
        paymentVerifiedByUserId: verifierUserId,
        registrationFeePaymentId: registrationFee.id,
      },
      select: PROFILE_SELECT,
    });

    return { updated, registrationFee, transaction };
  });

  const updated = result.updated;

  // ── Dual-approval gate ────────────────────────────────────────────────────
  // Check if the Registrar has already approved this student's application.
  // If BOTH approvals are now in place, set profileCompleted = true so the
  // student's next authenticated request routes to /dashboard/student.
  const application = await prisma.application.findUnique({
    where:  { userId },
    select: { status: true, id: true },
  });
  const registrarApproved = application?.status === 'ACCEPTED';

  // ── Notify Registrar when FO verifies payment ──────────────────────────────
  if (!registrarApproved) {
    try {
      const studentUser = await prisma.user.findUnique({
        where:  { id: userId },
        select: { fullName: true, email: true },
      });
      const registrars = await prisma.user.findMany({
        where: { role: 'REGISTRAR', status: 'ACTIVE' },
        select: { id: true },
        take: 50,
      });
      
      // Check for recent duplicate notifications
      const recentNotifs = await prisma.notification.findMany({
        where: {
          userId: { in: registrars.map(r => r.id) },
          entityType: 'Application',
          entityId: application?.id,
          type: 'PAYMENT_VERIFIED',
          createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
        },
        select: { userId: true },
      });
      const alreadyNotified = new Set(recentNotifs.map(n => n.userId));
      
      // Notify Registrars who haven't been notified recently
      await Promise.all(
        registrars
          .filter(r => !alreadyNotified.has(r.id))
          .map(r =>
            createNotification({
              userId:     r.id,
              title:      'Payment Verified - Ready for Admission Review',
              message:    `${studentUser?.fullName ?? 'A student'} (${studentUser?.email ?? ''}) has had their registration fee verified by Finance. Please review their admission application.`,
              type:       'PAYMENT_VERIFIED',
              entityType: 'Application',
              entityId:   application?.id ?? userId,
              actionTab:  'admissions',
            })
          )
      );
    } catch (err) {
      console.error('[FO Payment Verify] Registrar notification error:', err);
    }
  }

  if (registrarApproved) {
    await prisma.user.update({
      where: { id: userId },
      data:  { profileCompleted: true },
    });

    // ── Notify the Department Head when FO is the last approval ──────────────
    try {
      const sp = await prisma.studentProfile.findUnique({
        where:  { userId },
        select: { selectedDepartmentId: true },
      });
      const studentUser = await prisma.user.findUnique({
        where:  { id: userId },
        select: { fullName: true },
      });
      if (sp?.selectedDepartmentId && studentUser) {
        const app = await prisma.application.findUnique({
          where:  { userId },
          select: { program: true },
        });
        
        // Check for recent duplicate HOD notifications
        const recentHodNotifs = await prisma.notification.findMany({
          where: {
            entityType: 'StudentProfile',
            entityId: userId,
            type: 'SUCCESS',
            title: 'New Student Admitted',
            createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
          },
          select: { id: true },
        });
        
        if (recentHodNotifs.length === 0) {
          const hodRecord = await prisma.departmentHeadRecord.findFirst({
            where:  { departmentId: sp.selectedDepartmentId, isActive: true },
            select: { userId: true },
          });
          if (hodRecord) {
            await createNotification({
              userId:     hodRecord.userId,
              title:      'New Student Admitted',
              message:    `${studentUser.fullName} has been fully approved and admitted to your department${app ? ` (${app.program})` : ''}. They can now access the Student Dashboard.`,
              type:       'SUCCESS',
              entityType: 'StudentProfile',
              entityId:   userId,
              actionTab:  'students',
            });
          }
        }
      }
    } catch (err) {
      console.error('[FO Payment Verify] HOD notification error:', err);
    }
  }

  // ── Notify student ────────────────────────────────────────────────────────
  try {
    const message = registrarApproved
      ? 'Your registration fee payment has been verified and your admission is approved. You can now access the Student Dashboard!'
      : "Your registration fee payment has been verified by the Finance Office. You now appear in the Registrar's admissions queue.";

    createNotification({
      userId,
      title:   registrarApproved ? 'Registration Complete - Welcome!' : 'Payment Verified',
      message,
      type:    'SUCCESS',
      actionTab: 'financials',
    }).catch(() => {});
  } catch { /* ignore notification errors */ }

  return updated;
}

export async function unverifyRegistrationPayment(userId: string) {
  const profile = await prisma.studentProfile.findUnique({ where: { userId } });
  if (!profile) throw new Error('Student profile not found.');

  const updated = await prisma.studentProfile.update({
    where: { userId },
    data: {
      paymentVerifiedByFinance: false,
      paymentVerifiedAt: null,
      paymentVerifiedByUserId: null,
    },
    select: PROFILE_SELECT,
  });

  return updated;
}

export async function recordStudentPayment(
  paymentData: {
    studentRecordId: string;
    amount: number;
    paymentMethod: 'Cash' | 'Bank Transfer' | 'Telebirr' | 'Chapa';
    referenceNumber?: string;
    description?: string;
    category?: string;
  },
  cashierUserId: string
) {
  let account = await prisma.financialAccount.findUnique({
    where: { studentRecordId: paymentData.studentRecordId },
    include: { studentRecord: true },
  });

  if (!account) {
    account = await prisma.financialAccount.create({
      data: { studentRecordId: paymentData.studentRecordId, balance: 0 },
      include: { studentRecord: true },
    });
  }

  const receiptId = `REC-${Date.now().toString(36).toUpperCase()}`;

  const createdTx = await prisma.financialTransaction.create({
    data: {
      financialAccountId: account.id,
      type: 'PAYMENT',
      amount: -Math.abs(paymentData.amount),
      description: paymentData.description || `Payment via ${paymentData.paymentMethod}`,
      category: paymentData.category || 'Payment',
      financialCategory: 'STUDENT_TUITION', // Default to tuition for manual payments
      programType: account.studentRecord.programType,
      receiptId,
      referenceId: paymentData.referenceNumber || null,
      status: 'POSTED',
    },
  });

  const activeTxs = await prisma.financialTransaction.findMany({
    where: { financialAccountId: account.id, status: 'POSTED' },
    select: { amount: true },
  });

  const newBalance = activeTxs.reduce((sum, item) => sum + item.amount, 0);

  const updatedAccount = await prisma.financialAccount.update({
    where: { id: account.id },
    data: {
      balance: Math.round(newBalance * 100) / 100,
      lastUpdatedAt: new Date(),
    },
  });

  if (account.studentRecord?.userId) {
    try {
      createNotification({
        userId:    account.studentRecord.userId,
        title:     'Payment Received',
        message:   `Payment of ETB ${paymentData.amount.toLocaleString()} received via ${paymentData.paymentMethod}. Receipt ID: ${receiptId}`,
        type:      'SUCCESS',
        actionTab: 'financials',
      }).catch(() => {});
    } catch { /* ignore notification errors */ }
  }

  return { transaction: createdTx, account: updatedAccount, receiptId };
}

export async function listTransactions(params: {
  search?: string;
  type?: string;
  status?: string;
  programType?: 'TVET' | 'SHORT_PROGRAM';
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 20));
  const skip = (page - 1) * limit;

  const where: any = {};
  if (params.type) where.type = params.type;
  if (params.status) where.status = params.status;
  if (params.programType) {
    where.financialAccount = {
      studentRecord: {
        programType: params.programType,
      },
    };
  }
  if (params.search) {
    where.OR = [
      { description: { contains: params.search, mode: 'insensitive' } },
      { receiptId: { contains: params.search, mode: 'insensitive' } },
      { referenceId: { contains: params.search, mode: 'insensitive' } },
    ];
  }

  const [total, transactions] = await Promise.all([
    prisma.financialTransaction.count({ where }),
    prisma.financialTransaction.findMany({
      where,
      skip,
      take: limit,
      orderBy: { transactionDate: 'desc' },
      include: {
        financialAccount: {
          include: {
            studentRecord: {
              include: {
                user: { select: { fullName: true, email: true } },
                program: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  return { total, page, limit, totalPages: Math.ceil(total / limit), transactions };
}

export async function reverseTransaction(transactionId: string, reason: string, actorUserId: string, ipAddress?: string) {
  if (!reason || reason.trim().length < 3) {
    throw new Error('A valid reversal reason of at least 3 characters is required.');
  }

  const existingTx = await prisma.financialTransaction.findUnique({
    where: { id: transactionId },
    include: { financialAccount: true },
  });

  if (!existingTx) throw new Error('Financial transaction not found.');
  if (existingTx.status === 'REVERSED') throw new Error('Transaction is already reversed.');

  return prisma.$transaction(async (tx) => {
    // 1. Mark transaction as REVERSED
    const updatedTx = await tx.financialTransaction.update({
      where: { id: transactionId },
      data: { status: 'REVERSED' },
    });

    // 2. Revert related installment and submission if this was a tuition payment
    if (existingTx.receiptId) {
      const receipt = await tx.paymentReceipt.findFirst({
        where: { receiptNumber: existingTx.receiptId },
        include: { submission: true, installment: true },
      });

      if (receipt) {
        // Revert installment status back to DUE
        await tx.monthlyInstallment.update({
          where: { id: receipt.installmentId },
          data: {
            status: 'DUE',
            receiptId: null,
            activeSubmissionId: null,
          },
        });

        // Revert submission status to REJECTED with reversal reason
        await tx.paymentSubmission.update({
          where: { id: receipt.submissionId },
          data: {
            status: 'REJECTED',
            rejectionReason: `Payment reversed by Finance Officer: ${reason.trim()}`,
            reviewedAt: new Date(),
            reviewedByUserId: actorUserId,
          },
        });
      }
    }

    // 3. Recalculate balance if this was a student account transaction
    if (existingTx.financialAccountId) {
      const activeTxs = await tx.financialTransaction.findMany({
        where: { financialAccountId: existingTx.financialAccountId, status: 'POSTED' },
        select: { amount: true },
      });

      const newBalance = activeTxs.reduce((sum, item) => sum + item.amount, 0);

      const updatedAccount = await tx.financialAccount.update({
        where: { id: existingTx.financialAccountId },
        data: {
          balance: Math.round(newBalance * 100) / 100,
          lastUpdatedAt: new Date(),
        },
      });

      // 4. Create audit log
      try {
        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: 'PROFILE_COMPLETED' as any,
            ipAddress: ipAddress ?? null,
            metadata: {
              event: 'FO_TRANSACTION_REVERSED',
              transactionId,
              studentRecordId: existingTx.financialAccount?.studentRecordId ?? null,
              reversedAmount: existingTx.amount,
              reversalReason: reason.trim(),
              newBalance: updatedAccount.balance,
              installmentReverted: !!existingTx.receiptId,
            },
          },
        });
      } catch { /* ignore audit errors if enum mismatch */ }

      return { transaction: updatedTx, account: updatedAccount };
    }

    // For non-account transactions (staff, expenses), just return the reversed transaction
    return { transaction: updatedTx, account: null };
  });
}
