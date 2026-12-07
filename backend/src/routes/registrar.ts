/**
 * /api/registrar — Registrar Officer routes
 * All routes require: authenticate + requireRole([REGISTRAR, ADMIN, SUPER_ADMIN])
 */
import { Router, Response, Request } from 'express';
import { calculateProfileCompletion, getMissingFieldLabels } from '../services/profileCompletion';
import { awaitingFinanceVerificationWhere } from '../services/finance/foPaymentService';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { Role, ApplicationStatus, StudentStatus, CourseStatus, OfferingStatus, EnrollmentStatus, AccountStatus } from '@prisma/client';
import * as dashboard from '../services/registrar/dashboardService';
import * as students  from '../services/registrar/studentService';
import * as admissions from '../services/registrar/admissionService';
import * as courses   from '../services/registrar/courseService';
import * as offerings from '../services/registrar/offeringService';
import * as enrollments from '../services/registrar/enrollmentService';
import * as transcripts from '../services/registrar/transcriptService';
import * as graduation from '../services/registrar/graduationService';
import * as certificates from '../services/registrar/certificateService';
import * as reports from '../services/registrar/reportsService';
import { prisma } from '../lib/prisma';
import { syncCourseOfferingEnrollments } from '../services/registrar/enrollmentSyncService';
import { getGradeHistory } from '../services/student/gradesService';
import {
  broadcastTimetableCreated,
  broadcastTimetableUpdated,
  broadcastTimetableDeleted,
  broadcastTimetableConflict,
} from '../lib/socket';

const router = Router();
const REGISTRAR_ROLES = [Role.REGISTRAR, Role.ADMIN, Role.SUPER_ADMIN];
router.use(authenticate, requireRole(REGISTRAR_ROLES));

// ── helpers ─────────────────────────────────────────────────────────────────
type Q = Record<string, string | undefined>;
function q(req: Request): Q { return req.query as Q; }
function pid(req: Request, key = 'id'): string { return req.params[key] as string; }
function ok(res: Response, data: unknown, status = 200) { res.status(status).json(data); }
function fail(res: Response, err: unknown, status = 500) {
  const msg = err instanceof Error ? err.message : 'An unexpected error occurred';
  const s = (status === 500 && (msg.includes('not found') || msg.includes('Not found'))) ? 404 : status;
  res.status(s).json({ error: msg });
}
function pageParams(query: Q) {
  const page  = Math.max(1, parseInt(query.page  ?? '1',  10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10) || 20));
  return { page, limit };
}

// ══════════════════════════════════════════════════════════════════════════════
// DEPARTMENT MANAGEMENT
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/registrar/departments — list departments grouped as parent (TVET) + children (SP)
// Returns one entry per subject area; each entry contains the TVET dept as parent
// and its Short Program child as a nested branch. Academic data stays separate.
router.get('/departments', async (req: AuthRequest, res) => {
  try {
    const programType = req.query.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;

    if (programType === 'SHORT_PROGRAM') {
      // Return only Short Program departments (children with parentId != null)
      const spDepts = await prisma.department.findMany({
        where: { parentId: { not: null }, isActive: true, programType: 'SHORT_PROGRAM' },
        orderBy: { name: 'asc' },
        include: {
          programs: { select: { id: true, name: true, code: true, isActive: true }, orderBy: { name: 'asc' } },
          _count: {
            select: {
              studentRecords: true,
              courses: true,
              instructors: { where: { isActive: true } },
              programs: true,
            },
          },
        },
      });

      const result = spDepts.map(d => ({
        id:          d.id,
        name:        d.name,
        code:        d.code,
        programType: d.programType,
        description: d.description,
        isActive:    d.isActive,
        createdAt:   d.createdAt,
        updatedAt:   d.updatedAt,
        programs:    d.programs,
        _count:      d._count,
        departmentHeads: [],
        assignedHod: null,
        branches: [],
      }));

      ok(res, result);
      return;
    }

    // Return TVET departments (default or explicit programType=TVET)
    // Fetch all active parent (TVET) departments with their children, HOD, counts
    const parents = await prisma.department.findMany({
      where: { parentId: null, isActive: true, programType: 'TVET' }, // TVET = no parent
      orderBy: { name: 'asc' },
      include: {
        programs: { select: { id: true, name: true, code: true, isActive: true }, orderBy: { name: 'asc' } },
        departmentHeads: {
          where: { isActive: true },
          take: 1,
          include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        },
        _count: {
          select: {
            studentRecords: true,
            courses: true,
            instructors: { where: { isActive: true } },
            programs: true,
          },
        },
        children: {
          where: { isActive: true },
          include: {
            programs: { select: { id: true, name: true, code: true, isActive: true }, orderBy: { name: 'asc' } },
            _count: {
              select: {
                studentRecords: true,
                courses: true,
                instructors: { where: { isActive: true } },
                programs: true,
              },
            },
          },
        },
      },
    });

    const result = parents.map(p => {
      const hod = p.departmentHeads[0] ?? null;
      return {
        // Parent (TVET) fields
        id:          p.id,
        name:        p.name,
        code:        p.code,
        programType: p.programType,
        description: p.description,
        isActive:    p.isActive,
        createdAt:   p.createdAt,
        updatedAt:   p.updatedAt,
        // HOD is always on the parent
        departmentHeads: p.departmentHeads,
        assignedHod: hod ? {
          id:         hod.user.id,
          recordId:   hod.id,
          name:       hod.user.fullName,
          email:      hod.user.email,
          phone:      hod.user.phone,
          employeeId: hod.employeeId,
          title:      hod.title,
        } : null,
        // Aggregate counts across parent + all children
        programs: p.programs,
        _count: p._count,
        // Children branches (SP depts) — academic data stays separate
        branches: p.children.map(c => ({
          id:          c.id,
          name:        c.name,
          code:        c.code,
          programType: c.programType,
          description: c.description,
          isActive:    c.isActive,
          programs:    c.programs,
          _count:      c._count,
        })),
      };
    });

    ok(res, result);
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/departments — create department
router.post('/departments', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name:        z.string().min(2).max(100),
      code:        z.string().min(2).max(20),
      description: z.string().optional(),
      programType: z.enum(['TVET', 'SHORT_PROGRAM']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    const dept = await prisma.department.create({
      data: {
        name:        parsed.data.name,
        code:        parsed.data.code.toUpperCase(),
        description: parsed.data.description,
      },
    });
    ok(res, dept, 201);
  } catch (e) { fail(res, e); }
});

// PATCH /api/registrar/departments/:id — update department
router.patch('/departments/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const schema = z.object({
      name:        z.string().min(2).max(100).optional(),
      code:        z.string().min(2).max(20).optional(),
      description: z.string().optional(),
      isActive:    z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    const dept = await prisma.department.update({
      where: { id },
      data:  {
        ...(parsed.data.name        && { name: parsed.data.name }),
        ...(parsed.data.code        && { code: parsed.data.code.toUpperCase() }),
        ...(parsed.data.description !== undefined && { description: parsed.data.description }),
        ...(parsed.data.isActive    !== undefined && { isActive: parsed.data.isActive }),
      },
    });
    ok(res, dept);
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/departments/eligible-hods — REMOVED (duplicate, superseded below)

// ── placeholder comment — route registered further down in this file ──────────────────────

// POST /api/registrar/departments/:id/assign-hod — REMOVED (duplicate, superseded below)

// ── placeholder comment — route registered further down in this file ──────────────────────

// DELETE /api/registrar/departments/:id/remove-hod — REMOVED (duplicate, superseded below)

// ── placeholder comment — route registered further down in this file ──────────────────────

// ══════════════════════════════════════════════════════════════════════════════
// DASHBOARD
// ══════════════════════════════════════════════════════════════════════════════
router.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const programType = req.query.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;
    ok(res, await dashboard.getDashboardStats(programType));
  } catch (e) { fail(res, e); }
});


// ══════════════════════════════════════════════════════════════════════════════
// STUDENTS
// ══════════════════════════════════════════════════════════════════════════════
router.get('/students', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await students.listStudents({
      page, limit,
      search:       qp.search,
      programType:  qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
      programId:    qp.programId,
      departmentId: qp.departmentId,
      status:       qp.status as StudentStatus | undefined,
      sortBy:       qp.sortBy,
      sortOrder:    qp.sortOrder as 'asc' | 'desc' | undefined,
      profileIncomplete: qp.profileIncomplete === 'true',
    }));
  } catch (e) { fail(res, e); }
});

router.get('/students/:id', async (req: AuthRequest, res) => {
  try {
    const s = await students.getStudentById(pid(req));
    if (!s) { res.status(404).json({ error: 'Student not found' }); return; }
    ok(res, s);
  } catch (e) { fail(res, e); }
});

router.patch('/students/:id/status', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ status: z.nativeEnum(StudentStatus) }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Invalid status' }); return; }
    ok(res, await students.updateStudentStatus(pid(req), parsed.data.status, req.user!.userId));
  } catch (e) { fail(res, e, 400); }
});

router.post('/students/:id/remind-profile', async (req: AuthRequest, res) => {
  try {
    ok(res, await students.sendProfileReminder(pid(req)));
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ADMISSIONS
// ══════════════════════════════════════════════════════════════════════════════
// ADMISSIONS — Students who completed onboarding and have FO payment approval
// Automatically transitioned from Onboardings when Finance Officer verifies payment
// ══════════════════════════════════════════════════════════════════════════════

router.get('/admissions', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const { page, limit } = pageParams(qp);
    const skip = (page - 1) * limit;

    // stage=awaiting_finance → students who paid but Finance has not verified yet
    // (read-only for the Registrar; approval still requires Finance verification).
    // Default → students whose payment the Finance Officer has verified.
    const awaitingFinance = qp.stage === 'awaiting_finance';
    const where: any = awaitingFinance
      ? awaitingFinanceVerificationWhere()
      : { paymentVerifiedByFinance: true };
    
    // Filter by approval status (profileCompleted in User table)
    // approved=true means User.profileCompleted=true (Registrar already approved)
    // approved=false means User.profileCompleted=false (pending Registrar approval)
    const userWhere: any = {};
    if (awaitingFinance) {
      userWhere.profileCompleted = false;
    } else if (qp.approved === 'true') {
      userWhere.profileCompleted = true;
    } else if (qp.approved === 'false') {
      userWhere.profileCompleted = false;
    }
    
    if (qp.search) {
      userWhere.OR = [
        { fullName: { contains: qp.search, mode: 'insensitive' } },
        { email:    { contains: qp.search, mode: 'insensitive' } },
        { phone:    { contains: qp.search, mode: 'insensitive' } },
      ];
    }

    if (Object.keys(userWhere).length > 0) {
      where.user = userWhere;
    }

    // Optional filters
    if (qp.program) where.program = qp.program;
    if (qp.programType) where.programType = qp.programType;
    if (qp.departmentId) where.selectedDepartmentId = qp.departmentId;

    const [total, profiles] = await Promise.all([
      prisma.studentProfile.count({ where }),
      prisma.studentProfile.findMany({
        where, skip, take: limit,
        orderBy: awaitingFinance ? { createdAt: 'desc' } : { paymentVerifiedAt: 'desc' },
        select: {
          userId:                   true,
          registrationFeePaid:      true,
          registrationFeePaidAt:    true,
          departmentSelected:       true,
          paymentVerifiedByFinance:  true,
          paymentVerifiedAt:        true,
          paymentVerifiedByUserId:  true,
          notifiedByRegistrar:      true,
          notifiedAt:               true,
          selectedDepartmentId:     true,
          program:                  true,
          programType:              true,
          shortProgramDuration:     true,
          matricResult:             true,
          ministryResult:           true,
          transcriptUrl:            true,
          profilePictureUrl:        true,
          nationalId:               true,
          createdAt:                true,
          // Fields needed to compute profile completion
          nationality: true, dob: true, gender: true, city: true,
          academicYear: true, semester: true, emergencyName: true, emergencyPhone: true,
          user: { select: { id: true, fullName: true, email: true, phone: true, createdAt: true, profileCompleted: true } },
          selectedDepartment: { select: { id: true, name: true, code: true } },
        },
      }),
    ]);

    const admissions = profiles.map(p => ({
      ...p,
      profileCompletion: calculateProfileCompletion(p as any),
      missingFields:     getMissingFieldLabels(p as any),
    }));

    ok(res, {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      admissions,
    });
  } catch (e) { fail(res, e); }
});

router.get('/admissions/:id', async (req: AuthRequest, res) => {
  try {
    const userId = pid(req);
    const profile = await prisma.studentProfile.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, role: true, createdAt: true } },
        selectedDepartment: { select: { id: true, name: true, code: true } },
      },
    });
    
    if (!profile || !profile.paymentVerifiedByFinance) {
      res.status(404).json({ error: 'Admission record not found or not yet payment-verified' });
      return;
    }
    
    ok(res, profile);
  } catch (e) { fail(res, e); }
});

router.patch('/admissions/:id/approve', async (req: AuthRequest, res) => {
  try {
    const userId = pid(req);
    const { comment } = req.body as { comment?: string };
    
    // Check if student is in admissions (payment verified)
    const profile = await prisma.studentProfile.findUnique({ where: { userId } });
    if (!profile || !profile.paymentVerifiedByFinance) {
      res.status(404).json({ error: 'Student not found in admissions or payment not verified' });
      return;
    }

    // Get the Application record using userId
    const application = await prisma.application.findUnique({ where: { userId } });
    if (!application) {
      res.status(404).json({ error: 'Application record not found for this student' });
      return;
    }

    // Use existing approval service which handles HOD notification
    ok(res, await admissions.approveApplication(application.id, req.user!.userId, comment));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[Approve Admission] Error:', msg);
    const status = (e instanceof Error) ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

router.patch('/admissions/:id/reject', async (req: AuthRequest, res) => {
  try {
    const userId = pid(req);
    const parsed = z.object({ reason: z.string().min(5, 'Reason must be at least 5 characters') }).safeParse(req.body);
    if (!parsed.success) { 
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Reason required' });
      return;
    }
    
    // Check if student is in admissions
    const profile = await prisma.studentProfile.findUnique({ where: { userId } });
    if (!profile || !profile.paymentVerifiedByFinance) {
      res.status(404).json({ error: 'Student not found in admissions' });
      return;
    }

    // Get the Application record using userId
    const application = await prisma.application.findUnique({ where: { userId } });
    if (!application) {
      res.status(404).json({ error: 'Application record not found for this student' });
      return;
    }

    ok(res, await admissions.rejectApplication(application.id, req.user!.userId, parsed.data.reason));
  } catch (e) { fail(res, e, 400); }
});

router.patch('/admissions/:id/request-correction', async (req: AuthRequest, res) => {
  try {
    const userId = pid(req);
    const parsed = z.object({ comment: z.string().min(5) }).safeParse(req.body);
    if (!parsed.success) { 
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Comment required' });
      return;
    }
    
    // Check if student is in admissions
    const profile = await prisma.studentProfile.findUnique({ where: { userId } });
    if (!profile || !profile.paymentVerifiedByFinance) {
      res.status(404).json({ error: 'Student not found in admissions' });
      return;
    }

    // Get the Application record using userId
    const application = await prisma.application.findUnique({ where: { userId } });
    if (!application) {
      res.status(404).json({ error: 'Application record not found for this student' });
      return;
    }

    ok(res, await admissions.requestCorrection(application.id, req.user!.userId, parsed.data.comment));
  } catch (e) { fail(res, e, 400); }
});

router.post('/admissions/:id/comments', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ comment: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Comment is required' }); return; }
    ok(res, await admissions.addComment(pid(req), req.user!.userId, parsed.data.comment));
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// COURSES
// ══════════════════════════════════════════════════════════════════════════════
router.get('/courses', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await courses.listCourses({
      page, limit,
      search:       qp.search,
      departmentId: qp.departmentId,
      status:       qp.status as CourseStatus | undefined,
      programType:  qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.get('/courses/meta', async (req: AuthRequest, res) => {
  try {
    const programType = req.query.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;
    const [depts, progs] = await Promise.all([
      courses.listDepartments(programType),
      courses.listPrograms(undefined, programType),
    ]);
    ok(res, { departments: depts, programs: progs });
  } catch (e) { fail(res, e); }
});

router.get('/courses/:id', async (req: AuthRequest, res) => {
  try {
    const c = await courses.getCourseById(pid(req));
    if (!c) { res.status(404).json({ error: 'Course not found' }); return; }
    ok(res, c);
  } catch (e) { fail(res, e); }
});

// ═══════════════════════════════════════════════════════════════════════════
// COURSE CREATION/EDITING — REMOVED
// ═══════════════════════════════════════════════════════════════════════════
// Per updated role permissions, Registrar does NOT create or edit courses.
// Head of Department (HOD) manages courses within their authorized department.
// Use /api/department-head/courses endpoints for course creation/editing.
//
// Registrar retains read-only course access for oversight and reporting:
// - GET /api/registrar/courses (list)
// - GET /api/registrar/courses/meta (metadata)
// - GET /api/registrar/courses/:id (details)
// ═══════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════════
// DEPARTMENTS & ASSIGN INSTRUCTOR ACADEMIC STRUCTURE
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/registrar/departments — list departments with complete card information
// NOTE: The canonical GET /departments handler is registered above (grouped parent+children).
// This previous flat-list version has been replaced.

// GET /api/registrar/departments/eligible-hods — list instructors/employees who can be assigned as HOD
// Excludes anyone who already has an active DepartmentHeadRecord (they are already an HOD)
router.get('/departments/eligible-hods', async (req: AuthRequest, res) => {
  try {
    const users = await prisma.user.findMany({
      where: {
        role: { in: [Role.INSTRUCTOR, Role.DEPARTMENT_HEAD, Role.ADMIN] },
        status: 'ACTIVE',
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        instructorRecord: {
          select: {
            id: true,
            employeeId: true,
            title: true,
            department: { select: { id: true, name: true, code: true } },
          },
        },
        departmentHeadRecord: {
          select: {
            id: true,
            employeeId: true,
            title: true,
            isActive: true,
            department: { select: { id: true, name: true, code: true } },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const formatted = users
      // Filter out anyone who is already an active HOD somewhere
      .filter((u) => !(u.departmentHeadRecord?.isActive))
      .map((u) => ({
        // Use instructorRecord id as primary id for backward-compat; fall back to userId
        id:                    u.instructorRecord?.id ?? u.id,
        userId:                u.id,
        name:                  u.fullName,
        email:                 u.email,
        phone:                 u.phone,
        systemRole:            u.role,
        employeeId:            u.instructorRecord?.employeeId || u.departmentHeadRecord?.employeeId || `EMP-${u.id.slice(0, 6).toUpperCase()}`,
        title:                 u.instructorRecord?.title || 'Faculty Member',
        currentHodDept:        null,   // always null here — active HODs are filtered out above
        primaryInstructorDept: u.instructorRecord?.department || null,
        // Keep _count for any frontend code that still reads it
        _count: { departmentHeadRecords: 0 },
        user: { id: u.id, fullName: u.fullName, email: u.email, role: u.role },
        department: u.instructorRecord?.department || null,
        specialization: null,
        departmentId: u.instructorRecord?.id ? undefined : undefined,
      }));

    ok(res, formatted);
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/departments — create a new department scoped to programType
router.post('/departments', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      code: z.string().min(2).max(15),
      description: z.string().optional(),
      programType: z.enum(['TVET', 'SHORT_PROGRAM']).default('TVET'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const codeUpper = parsed.data.code.trim().toUpperCase();
    const nameTrim = parsed.data.name.trim();
    const programType = parsed.data.programType as any;

    const existing = await prisma.department.findFirst({
      where: { name: nameTrim, programType },
    });
    if (existing) { res.status(400).json({ error: `A ${programType === 'SHORT_PROGRAM' ? 'Short Program' : 'TVET'} department with this name already exists.` }); return; }

    const existingCode = await prisma.department.findFirst({
      where: { code: codeUpper, programType },
    });
    if (existingCode) { res.status(400).json({ error: `A ${programType === 'SHORT_PROGRAM' ? 'Short Program' : 'TVET'} department with this code already exists.` }); return; }

    const dept = await prisma.department.create({
      data: {
        name: nameTrim,
        code: codeUpper,
        programType,
        description: parsed.data.description?.trim() ?? null,
        isActive: true,
      },
    });

    ok(res, dept, 201);
  } catch (e) { fail(res, e, 400); }
});

// PATCH /api/registrar/departments/:id — update a department
router.patch('/departments/:id', async (req: AuthRequest, res) => {
  try {
    const id = pid(req);
    const existing = await prisma.department.findUnique({ where: { id } });
    if (!existing) { res.status(404).json({ error: 'Department not found' }); return; }

    const schema = z.object({
      name: z.string().min(2).max(100).optional(),
      code: z.string().min(2).max(15).optional(),
      description: z.string().optional().nullable(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    if (parsed.data.name && parsed.data.name.trim() !== existing.name) {
      const conflict = await prisma.department.findFirst({
        where: {
          name: parsed.data.name.trim(),
          programType: existing.programType,
          id: { not: id },
        },
      });
      if (conflict) { res.status(400).json({ error: 'Another department with this name already exists in this academic context.' }); return; }
    }

    if (parsed.data.code && parsed.data.code.trim().toUpperCase() !== existing.code) {
      const conflictCode = await prisma.department.findFirst({
        where: {
          code: parsed.data.code.trim().toUpperCase(),
          programType: existing.programType,
          id: { not: id },
        },
      });
      if (conflictCode) { res.status(400).json({ error: 'Another department with this code already exists in this academic context.' }); return; }
    }

    const updated = await prisma.department.update({
      where: { id },
      data: {
        ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.code ? { code: parsed.data.code.trim().toUpperCase() } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description?.trim() ?? null } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// POST /api/registrar/departments/:id/assign-hod — assign or replace Head of Department
// HOD is always assigned to the parent (TVET) department.
// If a child (SP) department id is passed, we resolve the parent automatically.
router.post('/departments/:id/assign-hod', async (req: AuthRequest, res) => {
  try {
    let deptId = pid(req);

    // Resolve to parent dept if a child (SP) dept id was passed
    const deptRaw = await prisma.department.findUnique({
      where: { id: deptId },
      select: { id: true, name: true, programType: true, parentId: true },
    });
    if (!deptRaw) { res.status(404).json({ error: 'Department not found' }); return; }

    // If the selected dept is a child (has parentId), use the parent for HOD assignment
    if (deptRaw.parentId) {
      deptId = deptRaw.parentId;
    }

    const dept = await prisma.department.findUnique({ where: { id: deptId } });
    if (!dept) { res.status(404).json({ error: 'Department not found' }); return; }

    const schema = z.object({
      userId: z.string().uuid(),
      title: z.string().min(1).max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const { userId, title } = parsed.data;
    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        instructorRecord: true,
        departmentHeadRecord: true,
      },
    });

    if (!targetUser) {
      res.status(404).json({ error: 'Selected user was not found.' });
      return;
    }

    // ── Guard 1: the employee is already an active HOD somewhere ──────────
    if (targetUser.departmentHeadRecord?.isActive) {
      const existingDept = await prisma.department.findUnique({
        where: { id: targetUser.departmentHeadRecord.departmentId },
        select: { name: true },
      });
      res.status(409).json({
        error: `${targetUser.fullName} is already the Head of Department for ${existingDept?.name ?? 'another department'}. Remove that assignment first.`,
      });
      return;
    }

    // ── Guard 2: the target department already has a different active HOD ─
    const existingHod = await prisma.departmentHeadRecord.findFirst({
      where: { departmentId: deptId, isActive: true },
      include: { user: { select: { fullName: true } } },
    });
    if (existingHod && existingHod.userId !== userId) {
      res.status(409).json({
        error: `${dept.name} already has an active HOD (${existingHod.user.fullName}). Remove that assignment before assigning a new one.`,
      });
      return;
    }

    // Atomic transaction: deactivate any stale HOD record and assign new HOD
    const result = await prisma.$transaction(async (tx) => {
      // 1. Deactivate any existing active HOD for this department (safety net)
      await tx.departmentHeadRecord.updateMany({
        where: { departmentId: deptId, isActive: true },
        data:  { isActive: false },
      });

      // 2. Determine employee ID to use
      const empId = targetUser.departmentHeadRecord?.employeeId ||
                    targetUser.instructorRecord?.employeeId ||
                    `HOD-${targetUser.id.slice(0, 6).toUpperCase()}`;

      // 3. Upsert DepartmentHeadRecord for the selected user
      let hodRec;
      if (targetUser.departmentHeadRecord) {
        hodRec = await tx.departmentHeadRecord.update({
          where: { userId },
          data: {
            departmentId: deptId,
            isActive:     true,
            title:        title || `Head of ${dept.name}`,
          },
        });
      } else {
        hodRec = await tx.departmentHeadRecord.create({
          data: {
            userId,
            departmentId: deptId,
            employeeId:   empId,
            title:        title || `Head of ${dept.name}`,
            isActive:     true,
          },
        });
      }

      // 4. Upgrade user role to DEPARTMENT_HEAD
      await tx.user.update({
        where: { id: userId },
        data:  { role: Role.DEPARTMENT_HEAD },
      });

      // 5. Sync role to HREmployee (if HR record exists)
      const { syncUserRoleToHR } = await import('../services/sync/staffRoleSync');
      await syncUserRoleToHR(userId, Role.DEPARTMENT_HEAD, tx, deptId);

      return hodRec;
    });

    ok(res, {
      success: true,
      message: `Successfully assigned ${targetUser.fullName} as Head of Department for ${dept.name}.`,
      departmentHeadRecord: result,
    });
  } catch (e) { fail(res, e, 400); }
});

// DELETE /api/registrar/departments/:id/remove-hod — remove/deactivate HOD assignment
router.delete('/departments/:id/remove-hod', async (req: AuthRequest, res) => {
  try {
    const deptId = pid(req);
    const dept = await prisma.department.findUnique({ where: { id: deptId } });
    if (!dept) { res.status(404).json({ error: 'Department not found' }); return; }

    // Find the active HOD record to get the userId for role downgrade
    const activeHod = await prisma.departmentHeadRecord.findFirst({
      where: { departmentId: deptId, isActive: true },
      include: { user: { include: { instructorRecord: true } } },
    });

    await prisma.$transaction(async (tx) => {
      await tx.departmentHeadRecord.updateMany({
        where: { departmentId: deptId, isActive: true },
        data:  { isActive: false },
      });

      // Downgrade role: if they have an InstructorRecord, revert to INSTRUCTOR
      if (activeHod?.user) {
        const downgradedRole = activeHod.user.instructorRecord
          ? Role.INSTRUCTOR
          : Role.ADMIN; // fallback — leave as-is by keeping current if no instructor record
        if (activeHod.user.instructorRecord) {
          await tx.user.update({
            where: { id: activeHod.userId },
            data:  { role: downgradedRole },
          });

          // Sync role downgrade to HREmployee
          const { syncUserRoleToHR } = await import('../services/sync/staffRoleSync');
          await syncUserRoleToHR(activeHod.userId, downgradedRole, tx, deptId);
        }
      }
    });

    ok(res, { success: true, message: `Head of Department removed from ${dept.name}.` });
  } catch (e) { fail(res, e, 400); }
});

// PATCH /api/registrar/departments/:id/toggle-status — hide/show department
router.patch('/departments/:id/toggle-status', async (req: AuthRequest, res) => {
  try {
    const id = pid(req);
    const existing = await prisma.department.findUnique({ where: { id } });
    if (!existing) { res.status(404).json({ error: 'Department not found' }); return; }

    const updated = await prisma.department.update({
      where: { id },
      data: { isActive: !existing.isActive },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// GET /api/registrar/departments/:id/structure — academic structure for department (programType-scoped)
router.get('/departments/:id/structure', async (req: AuthRequest, res) => {
  try {
    const deptId = pid(req);
    const qp = q(req);

    const dept = await prisma.department.findUnique({
      where: { id: deptId },
      select: { id: true, name: true, programType: true, parentId: true },
    });
    if (!dept) { res.status(404).json({ error: 'Department not found' }); return; }

    // Resolve parent department for instructor filtering
    // Instructors belong to parent dept, can teach both TVET and Short Program courses
    const parentDeptId = dept.parentId ?? dept.id;

    // List active semesters scoped to this department's programType
    const semesters = await prisma.semester.findMany({
      where: { isActive: true, programType: dept.programType },
      include: { academicYear: { select: { name: true } } },
      orderBy: [{ startDate: 'desc' }],
    });

    // Determine target semester
    let targetSemesterId = qp.semesterId as string | undefined;
    if (!targetSemesterId || targetSemesterId === 'current') {
      const current = semesters.find(s => s.isCurrent) ?? semesters[0];
      targetSemesterId = current?.id;
    }

    // Courses belonging to this department (always scoped by dept → programType is implicit)
    const coursesList = await prisma.course.findMany({
      where: { departmentId: deptId, status: CourseStatus.ACTIVE },
      orderBy: { code: 'asc' },
      include: {
        offerings: {
          where: {
            programType: dept.programType,
            ...(targetSemesterId ? { semesterId: targetSemesterId } : {}),
          },
          include: {
            instructor: {
              include: {
                user: { select: { id: true, fullName: true, email: true } },
              },
            },
            timetables: true,
          },
        },
      },
    });

    // Auto-ensure InstructorRecord exists for all active users with role INSTRUCTOR
    const activeInstructorUsers = await prisma.user.findMany({
      where: { role: Role.INSTRUCTOR, status: AccountStatus.ACTIVE },
      include: { instructorRecord: true },
    });
    for (const u of activeInstructorUsers) {
      if (!u.instructorRecord) {
        const defaultDept = await prisma.department.findFirst({ where: { isActive: true } });
        if (defaultDept) {
          await prisma.instructorRecord.create({
            data: {
              userId: u.id,
              employeeId: `INS-${u.id.slice(0, 6).toUpperCase()}`,
              title: 'Instructor',
              departmentId: defaultDept.id,
              isActive: true,
            },
          }).catch(() => {});
        }
      }
    }

    // Instructors from parent department (includes regular instructors)
    const instructors = await prisma.instructorRecord.findMany({
      where: { 
        isActive: true,
        departmentId: parentDeptId, // Filter by parent department
      },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
        department: { select: { id: true, name: true, code: true } },
      },
      orderBy: { user: { fullName: 'asc' } },
    });

    // HODs from parent department (who can also teach)
    const hods = await prisma.departmentHeadRecord.findMany({
      where: {
        isActive: true,
        departmentId: parentDeptId, // Filter by parent department
      },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
        department: { select: { id: true, name: true, code: true } },
      },
    });

    // Merge instructors and HODs into a unified list
    // HODs who don't have InstructorRecord should still appear as eligible instructors
    const hodUserIds = new Set(hods.map(h => h.user.id));
    const instructorUserIds = new Set(instructors.map(i => i.user.id));
    
    // Add HODs who aren't already in instructors list
    const hodAsInstructors = hods
      .filter(h => !instructorUserIds.has(h.user.id))
      .map(h => ({
        id: h.id, // Use HOD record ID
        userId: h.user.id,
        user: h.user,
        department: h.department,
        employeeId: h.employeeId,
        title: h.title,
        isActive: h.isActive,
        isHOD: true, // Flag to indicate this is HOD
      }));

    const allEligibleInstructors = [
      ...instructors.map(i => ({
        id: i.id,
        userId: i.user.id,
        user: i.user,
        department: i.department,
        employeeId: i.employeeId,
        title: i.title,
        isActive: i.isActive,
        isHOD: hodUserIds.has(i.user.id), // Mark if this instructor is also HOD
      })),
      ...hodAsInstructors,
    ];

    ok(res, {
      department: dept,
      semesters,
      selectedSemesterId: targetSemesterId,
      courses: coursesList.map(c => {
        const offering = c.offerings[0] ?? null;
        return {
          id: c.id,
          code: c.code,
          name: c.name,
          creditHours: c.creditHours,
          description: c.description,
          offeringId: offering?.id ?? null,
          instructorId: offering?.instructorId ?? null,
          instructor: offering?.instructor ?? null,
          shortProgramDuration: offering?.shortProgramDuration ?? null,
          capacity: offering?.capacity ?? 40,
          section: offering?.section ?? 'A',
          status: offering?.status ?? 'UNASSIGNED',
        };
      }),
      instructors: allEligibleInstructors,
    });
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/departments/:id/courses — add course (inherits dept programType)
router.post('/departments/:id/courses', async (req: AuthRequest, res) => {
  try {
    const departmentId = pid(req);
    const schema = z.object({
      code: z.string().min(2).max(20),
      name: z.string().min(3).max(200),
      description: z.string().optional(),
      creditHours: z.number().int().min(1).max(10).default(3),
      semesterId: z.string().uuid().optional(),
      instructorId: z.string().uuid().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const dept = await prisma.department.findUnique({ where: { id: departmentId }, select: { id: true, programType: true } });
    if (!dept) { res.status(404).json({ error: 'Department not found' }); return; }

    const codeUpper = parsed.data.code.trim().toUpperCase();

    const existing = await prisma.course.findFirst({ where: { code: codeUpper, programType: dept.programType } });
    if (existing) { res.status(400).json({ error: `Course code ${codeUpper} already exists in ${dept.programType === 'SHORT_PROGRAM' ? 'Short Program' : 'TVET'}.` }); return; }

    const course = await prisma.course.create({
      data: {
        code: codeUpper,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() ?? null,
        creditHours: parsed.data.creditHours,
        departmentId,
        programType: dept.programType,
        status: CourseStatus.ACTIVE,
      },
    });

    // If semesterId provided, create initial offering with same programType as department
    if (parsed.data.semesterId) {
      const initialOffering = await prisma.courseOffering.create({
        data: {
          courseId: course.id,
          semesterId: parsed.data.semesterId,
          instructorId: parsed.data.instructorId ?? null,
          programType: dept.programType,
          capacity: 40,
          section: 'A',
          status: parsed.data.instructorId ? OfferingStatus.INSTRUCTOR_ASSIGNED : OfferingStatus.DRAFT,
        },
      });
      await syncCourseOfferingEnrollments(initialOffering.id).catch(() => {});
    }

    ok(res, course, 201);
  } catch (e) { fail(res, e, 400); }
});

// PATCH /api/registrar/courses/:id — edit course details
router.patch('/courses/:id', async (req: AuthRequest, res) => {
  try {
    const courseId = pid(req);
    const schema = z.object({
      code: z.string().min(2).max(20).optional(),
      name: z.string().min(3).max(200).optional(),
      description: z.string().nullable().optional(),
      creditHours: z.number().int().min(1).max(10).optional(),
      status: z.nativeEnum(CourseStatus).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const course = await prisma.course.findUnique({ where: { id: courseId } });
    if (!course) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }

    if (parsed.data.code) {
      const newCode = parsed.data.code.trim().toUpperCase();
      if (newCode !== course.code) {
        const conflict = await prisma.course.findFirst({
          where: { code: newCode, programType: course.programType, id: { not: courseId } },
        });
        if (conflict) {
          res.status(400).json({
            error: `Course code ${newCode} already exists in ${course.programType === 'SHORT_PROGRAM' ? 'Short Program' : 'TVET'}.`,
          });
          return;
        }
      }
    }

    const updated = await prisma.course.update({
      where: { id: courseId },
      data: {
        ...(parsed.data.code ? { code: parsed.data.code.trim().toUpperCase() } : {}),
        ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description?.trim() ?? null } : {}),
        ...(parsed.data.creditHours ? { creditHours: parsed.data.creditHours } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
      },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// DELETE /api/registrar/courses/:id — delete a course (allows deleting test courses)
router.delete('/courses/:id', async (req: AuthRequest, res) => {
  try {
    const courseId = pid(req);
    const course = await prisma.course.findUnique({
      where: { id: courseId },
      include: {
        offerings: {
          include: {
            enrollments: true,
          },
        },
      },
    });

    if (!course) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }

    const totalEnrollments = course.offerings.reduce((sum, o) => sum + o.enrollments.length, 0);
    if (totalEnrollments > 0) {
      res.status(400).json({
        error: `Cannot delete course "${course.name}" (${course.code}): it has ${totalEnrollments} student enrollment(s). Drop enrollments first.`,
      });
      return;
    }

    const offeringIds = course.offerings.map(o => o.id);
    if (offeringIds.length > 0) {
      await prisma.timetableSlot.deleteMany({ where: { courseOfferingId: { in: offeringIds } } });
      await prisma.assignment.deleteMany({ where: { courseOfferingId: { in: offeringIds } } });
      await prisma.quiz.deleteMany({ where: { courseOfferingId: { in: offeringIds } } });
      await prisma.classSession.deleteMany({ where: { courseOfferingId: { in: offeringIds } } });
      await prisma.courseOffering.deleteMany({ where: { id: { in: offeringIds } } });
    }

    await prisma.coursePrerequisite.deleteMany({
      where: { OR: [{ courseId }, { prerequisiteId: courseId }] },
    });
    await prisma.programCourse.deleteMany({
      where: { courseId },
    });

    await prisma.course.delete({ where: { id: courseId } });

    ok(res, { success: true, message: `Course "${course.name}" (${course.code}) deleted successfully.` });
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// COURSE OFFERINGS
// ══════════════════════════════════════════════════════════════════════════════
router.get('/offerings', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await offerings.listOfferings({
      page, limit,
      search:      qp.search,
      semesterId:  qp.semesterId,
      status:      qp.status as OfferingStatus | undefined,
      courseId:    qp.courseId,
      programType: qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.get('/offerings/meta', async (req, res) => {
  try {
    const programType = req.query.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;
    const [sems, rooms, instrs] = await Promise.all([
      offerings.listSemesters(programType), offerings.listRooms(), offerings.listInstructors(),
    ]);
    ok(res, { semesters: sems, rooms, instructors: instrs });
  } catch (e) { fail(res, e); }
});

router.get('/offerings/:id', async (req: AuthRequest, res) => {
  try {
    const off = await offerings.getOfferingById(pid(req));
    if (!off) { res.status(404).json({ error: 'Offering not found' }); return; }
    ok(res, off);
  } catch (e) { fail(res, e); }
});

router.post('/offerings', async (req: AuthRequest, res) => {
  try {
    const slotSchema = z.object({ dayOfWeek: z.number().int().min(0).max(6), startTime: z.string(), endTime: z.string() });
    const schema = z.object({
      courseId: z.string().uuid(), semesterId: z.string().uuid(),
      instructorId: z.string().uuid().optional(), roomId: z.string().uuid().optional(),
      capacity: z.number().int().min(1).max(500).default(40),
      section: z.string().max(5).optional(), timetables: z.array(slotSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    ok(res, await offerings.createOffering(parsed.data, req.user!.userId), 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/offerings/:id', async (req: AuthRequest, res) => {
  try {
    const slotSchema = z.object({ dayOfWeek: z.number().int().min(0).max(6), startTime: z.string(), endTime: z.string() });
    const schema = z.object({
      instructorId: z.string().uuid().nullable().optional(),
      roomId: z.string().uuid().nullable().optional(),
      capacity: z.number().int().min(1).max(500).optional(),
      status: z.nativeEnum(OfferingStatus).optional(),
      timetables: z.array(slotSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    ok(res, await offerings.updateOffering(pid(req), parsed.data, req.user!.userId));
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ENROLLMENTS
// ══════════════════════════════════════════════════════════════════════════════
router.get('/enrollments', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await enrollments.listEnrollments({
      page, limit,
      search:      qp.search,
      offeringId:  qp.offeringId,
      studentId:   qp.studentId,
      status:      qp.status as EnrollmentStatus | undefined,
      programType: qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.get('/enrollments/student/:studentRecordId', async (req: AuthRequest, res) => {
  try {
    const result = await enrollments.getStudentEnrollments(pid(req,"studentRecordId"));
    if (!result) { res.status(404).json({ error: 'Student not found' }); return; }
    ok(res, result);
  } catch (e) { fail(res, e); }
});

router.post('/enrollments', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ studentRecordId: z.string().uuid(), courseOfferingId: z.string().uuid() }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    ok(res, await enrollments.addEnrollment({ ...parsed.data, registrarUserId: req.user!.userId }), 201);
  } catch (e) { fail(res, e, 400); }
});

router.post('/enrollments/force-add', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({
      studentRecordId: z.string().uuid(), courseOfferingId: z.string().uuid(),
      reason: z.string().min(5, 'Reason must be at least 5 characters'),
    }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    ok(res, await enrollments.forceAddEnrollment({ ...parsed.data, registrarUserId: req.user!.userId }), 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/enrollments/:id/drop', async (req: AuthRequest, res) => {
  try {
    const { reason } = req.body as { reason?: string };
    ok(res, await enrollments.dropEnrollment(pid(req), reason ?? '', req.user!.userId));
  } catch (e) { fail(res, e, 400); }
});

router.patch('/enrollments/:id/force-drop', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ reason: z.string().min(5, 'Reason must be at least 5 characters') }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Reason required' }); return; }
    ok(res, await enrollments.forceDropEnrollment({ enrollmentId: pid(req), reason: parsed.data.reason, registrarUserId: req.user!.userId }));
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// AUDIT LOGS
// ══════════════════════════════════════════════════════════════════════════════
router.get('/audit-logs', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    const skip = (page - 1) * limit;
    const where: Record<string, unknown> = {};
    if (qp.action)     where.action     = qp.action;
    if (qp.entityType) where.entityType = qp.entityType;
    if (qp.userId)     where.userId     = qp.userId;
    if (qp.from || qp.to) {
      const dateFilter: Record<string, Date> = {};
      if (qp.from) dateFilter.gte = new Date(qp.from);
      if (qp.to)   dateFilter.lte = new Date(qp.to);
      where.createdAt = dateFilter;
    }
    const [total, logs] = await Promise.all([
      prisma.registrarAuditLog.count({ where }),
      prisma.registrarAuditLog.findMany({
        where, skip, take: limit, orderBy: { createdAt: 'desc' },
        include: { user: { select: { fullName: true, role: true } } },
      }),
    ]);
    ok(res, { total, page, limit, totalPages: Math.ceil(total / limit), logs });
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// STAFF INVITATIONS (read-only for Registrar — for Admissions overview)
// ══════════════════════════════════════════════════════════════════════════════
router.get('/staff-invitations', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    const skip = (page - 1) * limit;
    const now = new Date();
    const where: any = {};

    if (qp.search) {
      const s = qp.search.trim();
      where.OR = [
        { fullName: { contains: s, mode: 'insensitive' } },
        { email:    { contains: s, mode: 'insensitive' } },
      ];
    }
    if (qp.role)   where.role = qp.role;
    if (qp.status === 'ACCEPTED') {
      where.acceptedAt = { not: null };
    } else if (qp.status === 'REVOKED') {
      where.acceptedAt = null; where.revokedAt = { not: null };
    } else if (qp.status === 'EXPIRED') {
      where.acceptedAt = null; where.revokedAt = null; where.expiresAt = { lte: now };
    } else if (qp.status === 'PENDING') {
      where.acceptedAt = null; where.revokedAt = null; where.expiresAt = { gt: now };
    }

    const [total, items] = await Promise.all([
      prisma.staffInvitation.count({ where }),
      prisma.staffInvitation.findMany({
        where, skip, take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          department:     { select: { id: true, name: true, code: true } },
          invitedByUser:  { select: { id: true, fullName: true } },
          acceptedByUser: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    const invitations = items.map(inv => ({
      id:             inv.id,
      fullName:       inv.fullName,
      email:          inv.email,
      role:           inv.role,
      positionTitle:  inv.positionTitle,
      employeeId:     inv.employeeId,
      department:     inv.department,
      invitedByUser:  inv.invitedByUser,
      acceptedByUser: inv.acceptedByUser,
      createdAt:      inv.createdAt,
      expiresAt:      inv.expiresAt,
      acceptedAt:     inv.acceptedAt,
      revokedAt:      inv.revokedAt,
      status: inv.acceptedAt ? 'ACCEPTED'
        : inv.revokedAt      ? 'REVOKED'
        : inv.expiresAt < now ? 'EXPIRED'
        : 'PENDING',
    }));

    ok(res, { total, page, limit, totalPages: Math.ceil(total / limit), invitations });
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ACADEMIC CALENDAR
// ══════════════════════════════════════════════════════════════════════════════
router.get('/calendar', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const where: Record<string, unknown> = {};
    if (qp.academicYearId) where.academicYearId = qp.academicYearId;
    if (qp.published === 'true') where.isPublished = true;
    const events = await prisma.academicCalendarEvent.findMany({
      where, orderBy: { startDate: 'asc' },
      include: { academicYear: { select: { name: true } } },
    });
    ok(res, events);
  } catch (e) { fail(res, e); }
});

router.post('/calendar', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(3), description: z.string().optional(),
      eventType: z.string(), startDate: z.string(), endDate: z.string(),
      isPublished: z.boolean().optional(), academicYearId: z.string().uuid().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    const event = await prisma.academicCalendarEvent.create({
      data: {
        title: parsed.data.title, description: parsed.data.description,
        eventType: parsed.data.eventType as any,
        startDate: new Date(parsed.data.startDate), endDate: new Date(parsed.data.endDate),
        isPublished: parsed.data.isPublished ?? false,
        academicYearId: parsed.data.academicYearId ?? null,
        createdBy: req.user!.userId,
      },
    });
    await prisma.registrarAuditLog.create({
      data: { userId: req.user!.userId, action: 'CALENDAR_EVENT_CREATED', entityType: 'AcademicCalendarEvent', entityId: event.id, description: `Calendar event created: ${event.title}` },
    });
    ok(res, event, 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/calendar/:id', async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const event = await prisma.academicCalendarEvent.update({
      where: { id: pid(req) },
      data: {
        title:       body.title       as string | undefined,
        description: body.description as string | undefined,
        startDate:   body.startDate ? new Date(body.startDate as string) : undefined,
        endDate:     body.endDate   ? new Date(body.endDate   as string) : undefined,
        isPublished: body.isPublished as boolean | undefined,
      },
    });
    await prisma.registrarAuditLog.create({
      data: { userId: req.user!.userId, action: 'CALENDAR_EVENT_UPDATED', entityType: 'AcademicCalendarEvent', entityId: pid(req), description: `Calendar event updated: ${event.title}` },
    });
    ok(res, event);
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ANNOUNCEMENTS
// ══════════════════════════════════════════════════════════════════════════════
router.get('/announcements', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    const skip = (page - 1) * limit;
    const where: Record<string, unknown> = {};
    if (qp.status) where.status = qp.status;
    const [total, announcements] = await Promise.all([
      prisma.announcement.count({ where }),
      prisma.announcement.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' } }),
    ]);
    ok(res, { total, page, limit, totalPages: Math.ceil(total / limit), announcements });
  } catch (e) { fail(res, e); }
});

router.post('/announcements', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(3), content: z.string().min(10),
      priority: z.enum(['HIGH', 'NORMAL', 'LOW']).optional(),
      targetAudience: z.string().optional(),
      publishDate: z.string().optional(), expirationDate: z.string().optional(),
      publish: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }
    const willPublish = parsed.data.publish === true;
    const ann = await prisma.announcement.create({
      data: {
        title: parsed.data.title, content: parsed.data.content,
        priority: parsed.data.priority ?? 'NORMAL',
        targetAudience: parsed.data.targetAudience ?? 'ALL',
        status: willPublish ? 'PUBLISHED' : 'DRAFT',
        publishDate:     parsed.data.publishDate    ? new Date(parsed.data.publishDate)    : null,
        expirationDate:  parsed.data.expirationDate ? new Date(parsed.data.expirationDate) : null,
        createdBy: req.user!.userId,
        publishedBy:  willPublish ? req.user!.userId : null,
        publishedAt:  willPublish ? new Date()       : null,
      },
    });
    if (willPublish) {
      await prisma.registrarAuditLog.create({
        data: { userId: req.user!.userId, action: 'ANNOUNCEMENT_PUBLISHED', entityType: 'Announcement', entityId: ann.id, description: `Announcement published: ${ann.title}` },
      });
    }
    ok(res, ann, 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/announcements/:id', async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const { publish, archive, ...rest } = body;
    const statusData: Record<string, unknown> = {};
    if (publish === true) { statusData.status = 'PUBLISHED'; statusData.publishedBy = req.user!.userId; statusData.publishedAt = new Date(); }
    if (archive === true) { statusData.status = 'ARCHIVED'; }
    const ann = await prisma.announcement.update({ where: { id: pid(req) }, data: { ...(rest as any), ...statusData } });
    if (publish === true) {
      await prisma.registrarAuditLog.create({
        data: { userId: req.user!.userId, action: 'ANNOUNCEMENT_PUBLISHED', entityType: 'Announcement', entityId: pid(req), description: `Announcement published: ${ann.title}` },
      });
    }
    ok(res, ann);
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// TRANSCRIPTS
// ══════════════════════════════════════════════════════════════════════════════
router.get('/transcripts', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await transcripts.listTranscriptRequests({
      page, limit, search: qp.search, status: qp.status,
      programType: qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.get('/transcripts/student/:studentRecordId', async (req: AuthRequest, res) => {
  try {
    const data = await transcripts.getTranscriptData(pid(req, 'studentRecordId'));
    if (!data) { res.status(404).json({ error: 'Student not found' }); return; }
    ok(res, data);
  } catch (e) { fail(res, e); }
});

router.post('/transcripts/request', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ studentRecordId: z.string().uuid(), purpose: z.string().optional() }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed' }); return; }
    ok(res, await transcripts.createTranscriptRequest(parsed.data.studentRecordId, parsed.data.purpose ?? ''), 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/transcripts/:id/approve', async (req: AuthRequest, res) => {
  try { ok(res, await transcripts.processTranscriptRequest(pid(req), 'approve', req.user!.userId)); }
  catch (e) { fail(res, e, 400); }
});

router.patch('/transcripts/:id/reject', async (req: AuthRequest, res) => {
  try {
    const { reason } = req.body as { reason?: string };
    ok(res, await transcripts.processTranscriptRequest(pid(req), 'reject', req.user!.userId, reason));
  } catch (e) { fail(res, e, 400); }
});

router.patch('/transcripts/:id/issue', async (req: AuthRequest, res) => {
  try { ok(res, await transcripts.processTranscriptRequest(pid(req), 'issue', req.user!.userId)); }
  catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// GRADUATION
// ══════════════════════════════════════════════════════════════════════════════
router.get('/graduation', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await graduation.listGraduationAudits({
      page, limit, search: qp.search, status: qp.status,
      programType: qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.post('/graduation/audit/:studentRecordId', async (req: AuthRequest, res) => {
  try {
    ok(res, await graduation.runGraduationAudit(pid(req, 'studentRecordId'), req.user!.userId));
  } catch (e) { fail(res, e, 400); }
});

router.patch('/graduation/:id/approve', async (req: AuthRequest, res) => {
  try {
    const { notes } = req.body as { notes?: string };
    ok(res, await graduation.reviewGraduation(pid(req), 'approve', req.user!.userId, notes));
  } catch (e) { fail(res, e, 400); }
});

router.patch('/graduation/:id/reject', async (req: AuthRequest, res) => {
  try {
    const { notes } = req.body as { notes?: string };
    ok(res, await graduation.reviewGraduation(pid(req), 'reject', req.user!.userId, notes));
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// CERTIFICATES
// ══════════════════════════════════════════════════════════════════════════════
router.get('/certificates', async (req: AuthRequest, res) => {
  try {
    const qp = q(req); const { page, limit } = pageParams(qp);
    ok(res, await certificates.listCertificates({
      page, limit, search: qp.search, status: qp.status,
      programType: qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.post('/certificates/issue', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ studentRecordId: z.string().uuid() }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'studentRecordId required' }); return; }
    ok(res, await certificates.issueCertificate(parsed.data.studentRecordId, req.user!.userId), 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/certificates/:id/revoke', async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ reason: z.string().min(5) }).safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Reason required (min 5 chars)' }); return; }
    ok(res, await certificates.revokeCertificate(pid(req), parsed.data.reason, req.user!.userId));
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// GLOBAL SEARCH — searches students, applications, courses, offerings,
// enrollments, certificates, transcripts in parallel with a single query.
// ══════════════════════════════════════════════════════════════════════════════
router.get('/search', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const term = qp.q?.trim();
    if (!term || term.length < 2) {
      ok(res, { query: term ?? '', results: [] });
      return;
    }

    const [studentRows, appRows, courseRows, offeringRows] = await Promise.all([
      prisma.studentRecord.findMany({
        where: {
          OR: [
            { studentId: { contains: term, mode: 'insensitive' } },
            { user: { fullName: { contains: term, mode: 'insensitive' } } },
            { user: { email:    { contains: term, mode: 'insensitive' } } },
          ],
        },
        take: 5,
        select: { id: true, studentId: true, status: true, user: { select: { fullName: true } }, program: { select: { name: true } } },
      }),
      prisma.application.findMany({
        where: {
          OR: [
            { fullName: { contains: term, mode: 'insensitive' } },
            { user: { email: { contains: term, mode: 'insensitive' } } },
          ],
        },
        take: 5,
        select: { id: true, fullName: true, status: true, program: true, submittedAt: true },
      }),
      prisma.course.findMany({
        where: {
          OR: [
            { code: { contains: term, mode: 'insensitive' } },
            { name: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, code: true, name: true, status: true, department: { select: { name: true } } },
      }),
      prisma.courseOffering.findMany({
        where: {
          OR: [
            { course: { code: { contains: term, mode: 'insensitive' } } },
            { course: { name: { contains: term, mode: 'insensitive' } } },
            { instructor: { user: { fullName: { contains: term, mode: 'insensitive' } } } },
          ],
        },
        take: 4,
        select: {
          id: true, status: true, section: true,
          course: { select: { code: true, name: true } },
          semester: { select: { name: true } },
        },
      }),
    ]);

    const results = [
      ...studentRows.map(s => ({
        type: 'student' as const,
        id: s.id,
        label: s.user.fullName,
        sub: `${s.studentId} · ${s.program.name}`,
        status: s.status,
        tab: 'students' as const,
      })),
      ...appRows.map(a => ({
        type: 'admission' as const,
        id: a.id,
        label: a.fullName,
        sub: `Application · ${a.program}`,
        status: a.status,
        tab: 'admissions' as const,
      })),
      ...courseRows.map(c => ({
        type: 'course' as const,
        id: c.id,
        label: `${c.code} — ${c.name}`,
        sub: c.department.name,
        status: c.status,
        tab: 'catalog' as const,
      })),
      ...offeringRows.map(o => ({
        type: 'offering' as const,
        id: o.id,
        label: `${o.course.code} — ${o.course.name} (${o.section})`,
        sub: o.semester.name,
        status: o.status,
        tab: 'offerings' as const,
      })),
    ];

    ok(res, { query: term, results });
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// SETTINGS — Profile, Password, Sessions, Registration Engine
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/registrar/settings/profile
router.get('/settings/profile', async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { id: true, fullName: true, email: true, phone: true, role: true, lastLoginAt: true, createdAt: true },
    });
    if (!user) { res.status(404).json({ error: 'User not found' }); return; }
    ok(res, user);
  } catch (e) { fail(res, e); }
});

// PATCH /api/registrar/settings/profile
router.patch('/settings/profile', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(100).optional(),
      email:    z.string().email().optional(),
      phone:    z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const { fullName, email, phone } = parsed.data;
    if (email) {
      const conflict = await prisma.user.findFirst({ where: { email, id: { not: req.user!.userId } } });
      if (conflict) { res.status(409).json({ error: 'Email already in use by another account' }); return; }
    }

    const updated = await prisma.user.update({
      where: { id: req.user!.userId },
      data: {
        ...(fullName && { fullName }),
        ...(email    && { email: email.toLowerCase() }),
        ...(phone    && { phone }),
      },
      select: { id: true, fullName: true, email: true, phone: true, role: true },
    });

    await prisma.registrarAuditLog.create({
      data: { userId: req.user!.userId, action: 'STUDENT_UPDATED', entityType: 'User', entityId: req.user!.userId, description: 'Registrar profile updated' },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// POST /api/registrar/settings/password
router.post('/settings/password', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword:     z.string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must be at most 128 characters long')
        .regex(/^[A-Za-z0-9]+$/, 'Password must contain only letters and numbers')
        .regex(/[A-Za-z]/, 'Password must contain at least one letter')
        .regex(/[0-9]/, 'Password must contain at least one number'),
      confirmPassword: z.string(),
    }).refine(d => d.newPassword === d.confirmPassword, {
      message: 'Passwords do not match', path: ['confirmPassword'],
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Validation failed' }); return; }

    const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { passwordHash: true } });
    if (!user) { res.status(404).json({ error: 'User not found' }); return; }
    if (!user.passwordHash) { res.status(400).json({ error: 'No password set on this account (OAuth-only account).' }); return; }

    const valid = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
    if (!valid) { res.status(400).json({ error: 'Current password is incorrect' }); return; }

    const newHash = await bcrypt.hash(parsed.data.newPassword, 12);
    await prisma.user.update({ where: { id: req.user!.userId }, data: { passwordHash: newHash } });

    // Revoke all other sessions for security
    const currentSessionId = req.user!.sessionId;
    await prisma.session.updateMany({
      where: { userId: req.user!.userId, id: { not: currentSessionId } },
      data: { isRevoked: true },
    });

    await prisma.auditLog.create({
      data: { userId: req.user!.userId, action: 'PASSWORD_CHANGED', ipAddress: (req.ip ?? '').slice(0, 45) || null, userAgent: (req.headers['user-agent'] ?? '').slice(0, 255) || null },
    });

    ok(res, { success: true, message: 'Password updated. Other sessions have been revoked.' });
  } catch (e) { fail(res, e, 400); }
});

// GET /api/registrar/settings/sessions
router.get('/settings/sessions', async (req: AuthRequest, res) => {
  try {
    const sessions = await prisma.session.findMany({
      where: { userId: req.user!.userId, isRevoked: false, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, deviceInfo: true, ipAddress: true, lastUsedAt: true, createdAt: true, expiresAt: true },
    });
    const currentSessionId = req.user!.sessionId;
    ok(res, sessions.map(s => ({ ...s, isCurrent: s.id === currentSessionId })));
  } catch (e) { fail(res, e); }
});

// DELETE /api/registrar/settings/sessions/:sessionId
router.delete('/settings/sessions/:sessionId', async (req: AuthRequest, res) => {
  try {
    const sessionId = pid(req, 'sessionId');
    if (sessionId === req.user!.sessionId) { res.status(400).json({ error: 'Cannot revoke your current session. Use logout instead.' }); return; }

    const session = await prisma.session.findFirst({ where: { id: sessionId, userId: req.user!.userId } });
    if (!session) { res.status(404).json({ error: 'Session not found' }); return; }

    await prisma.session.update({ where: { id: sessionId }, data: { isRevoked: true } });

    await prisma.auditLog.create({
      data: { userId: req.user!.userId, action: 'SESSION_REVOKED', metadata: { revokedSessionId: sessionId } },
    });

    ok(res, { success: true });
  } catch (e) { fail(res, e, 400); }
});

// DELETE /api/registrar/settings/sessions — revoke ALL other sessions
router.delete('/settings/sessions', async (req: AuthRequest, res) => {
  try {
    const { count } = await prisma.session.updateMany({
      where: { userId: req.user!.userId, id: { not: req.user!.sessionId }, isRevoked: false },
      data: { isRevoked: true },
    });
    ok(res, { success: true, revokedCount: count });
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/settings/registration
router.get('/settings/registration', async (req: AuthRequest, res) => {
  try {
    // Derive from current/active semester
    const semester = await prisma.semester.findFirst({
      where: { isCurrent: true },
      include: { academicYear: { select: { name: true } } },
    });
    ok(res, {
      semesterId:       semester?.id ?? null,
      semesterName:     semester ? `${semester.name} — ${semester.academicYear.name}` : null,
      registrationOpen: semester ? new Date() >= semester.registrationStart && new Date() <= semester.registrationEnd : false,
      registrationStart: semester?.registrationStart ?? null,
      registrationEnd:   semester?.registrationEnd ?? null,
      addDropDeadline:   semester?.addDropDeadline ?? null,
      isCurrent:         semester?.isCurrent ?? false,
    });
  } catch (e) { fail(res, e); }
});

// PATCH /api/registrar/settings/registration — update current semester dates
router.patch('/settings/registration', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      semesterId:        z.string().uuid().optional(),
      registrationStart: z.string().datetime().optional(),
      registrationEnd:   z.string().datetime().optional(),
      addDropDeadline:   z.string().datetime().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const { semesterId, ...dates } = parsed.data;
    const target = semesterId ?? (await prisma.semester.findFirst({ where: { isCurrent: true } }))?.id;
    if (!target) { res.status(404).json({ error: 'No current semester found' }); return; }

    const updated = await prisma.semester.update({
      where: { id: target },
      data: {
        ...(dates.registrationStart && { registrationStart: new Date(dates.registrationStart) }),
        ...(dates.registrationEnd   && { registrationEnd:   new Date(dates.registrationEnd) }),
        ...(dates.addDropDeadline   && { addDropDeadline:   new Date(dates.addDropDeadline) }),
      },
    });

    await prisma.registrarAuditLog.create({
      data: { userId: req.user!.userId, action: 'CALENDAR_EVENT_UPDATED', entityType: 'Semester', entityId: target, description: 'Registration dates updated' },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ACADEMIC PERIOD LIFECYCLE (TVET SEMESTERS & SHORT PROGRAM TERMS)
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/registrar/academic-years — list academic years for period creation
router.get('/academic-years', async (_req: AuthRequest, res) => {
  try {
    const years = await prisma.academicYear.findMany({
      orderBy: { startDate: 'desc' },
      select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true, isActive: true },
    });
    ok(res, years);
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/academic-periods — list TVET semesters and Short Program terms
router.get('/academic-periods', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const programType = qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;

    const periods = await prisma.semester.findMany({
      where: programType ? { programType } : undefined,
      include: {
        academicYear: { select: { id: true, name: true, startDate: true, endDate: true } },
        _count: { select: { offerings: true } },
      },
      orderBy: [
        { academicYear: { startDate: 'desc' } },
        { programType: 'asc' },
        { termOrder: 'asc' },
      ],
    });

    const periodIds = periods.map(p => p.id);
    const enrollments = await prisma.enrollment.findMany({
      where: {
        courseOffering: { semesterId: { in: periodIds } },
        status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.FORCE_ADDED] },
      },
      select: {
        studentRecordId: true,
        courseOffering: { select: { semesterId: true } },
      },
    });

    const studentMap = new Map<string, Set<string>>();
    for (const e of enrollments) {
      const sId = e.courseOffering.semesterId;
      if (!studentMap.has(sId)) studentMap.set(sId, new Set());
      studentMap.get(sId)!.add(e.studentRecordId);
    }

    const result = periods.map(p => ({
      id: p.id,
      name: p.name,
      academicYearId: p.academicYearId,
      academicYearName: p.academicYear?.name ?? '',
      programType: p.programType,
      termOrder: p.termOrder ?? 1,
      durationWeeks: p.durationWeeks ?? (p.programType === 'SHORT_PROGRAM' ? 12 : 16),
      startDate: p.startDate,
      endDate: p.endDate,
      registrationStart: p.registrationStart,
      registrationEnd: p.registrationEnd,
      addDropDeadline: p.addDropDeadline,
      isCurrent: p.isCurrent,
      isClosed: p.isClosed,
      closedAt: p.closedAt,
      closedBy: p.closedBy,
      courseCount: p._count.offerings,
      studentCount: studentMap.get(p.id)?.size ?? 0,
    }));

    ok(res, result);
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/academic-periods/suggest-name — get suggested next term/semester name
router.get('/academic-periods/suggest-name', async (req: AuthRequest, res) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    const programType = req.query.programType as string;

    if (!academicYearId || !programType || !['TVET', 'SHORT_PROGRAM'].includes(programType)) {
      res.status(400).json({ error: 'academicYearId and valid programType are required' });
      return;
    }

    // Find existing semesters for this academic year and program type
    const existingSemesters = await prisma.semester.findMany({
      where: { academicYearId, programType: programType as 'TVET' | 'SHORT_PROGRAM' },
      orderBy: { termOrder: 'desc' },
      select: { termOrder: true, name: true },
    });

    const nextOrder = existingSemesters.length > 0 ? (existingSemesters[0].termOrder || 0) + 1 : 1;
    
    // Generate name dynamically
    const romanNumerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
    const baseName = programType === 'SHORT_PROGRAM' ? 'Term' : 'Semester';
    const suggestedName = `${baseName} ${romanNumerals[nextOrder - 1] || nextOrder}`;

    ok(res, {
      suggestedName,
      nextOrder,
      existingCount: existingSemesters.length,
      existingTerms: existingSemesters.map(s => s.name),
    });
  } catch (e) { fail(res, e, 400); }
});

// POST /api/registrar/academic-periods — create a new TVET semester or Short Program term
router.post('/academic-periods', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      academicYearId: z.string().uuid(),
      name: z.string().min(1).optional(), // Make name optional since we'll auto-generate it
      programType: z.enum(['TVET', 'SHORT_PROGRAM']),
      termOrder: z.number().int().min(1).optional(), // Will be auto-calculated
      durationWeeks: z.number().int().min(1).optional(),
      startDate: z.string().datetime(),
      endDate: z.string().datetime(),
      registrationStart: z.string().datetime().optional(),
      registrationEnd: z.string().datetime().optional(),
      addDropDeadline: z.string().datetime().optional(),
      isCurrent: z.boolean().optional().default(false),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { academicYearId, name: inputName, programType, termOrder: inputTermOrder, durationWeeks, startDate, endDate, registrationStart, registrationEnd, addDropDeadline, isCurrent } = parsed.data;

    // Auto-calculate termOrder by finding the highest existing termOrder for this academicYear + programType
    let termOrder = inputTermOrder;
    let name = inputName;
    
    if (!termOrder || !name) {
      const existingSemesters = await prisma.semester.findMany({
        where: { academicYearId, programType },
        orderBy: { termOrder: 'desc' },
        take: 1,
      });

      const nextOrder = existingSemesters.length > 0 ? (existingSemesters[0].termOrder || 0) + 1 : 1;
      termOrder = termOrder || nextOrder;
      
      // Generate name if not provided: "Term I", "Term II", etc. for SHORT_PROGRAM, "Semester I", "Semester II", etc. for TVET
      if (!name) {
        const romanNumerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
        const baseName = programType === 'SHORT_PROGRAM' ? 'Term' : 'Semester';
        name = `${baseName} ${romanNumerals[nextOrder - 1] || nextOrder}`;
      }
    }

    // Validate naming convention strictly per requirements:
    // TVET must be Semester, Short Program must be Term (never Semester!)
    if (programType === 'SHORT_PROGRAM' && name.toLowerCase().includes('semester')) {
      res.status(400).json({ error: 'Short Program periods must be designated as "Term" (e.g., "Term I"), never "Semester".' });
      return;
    }

    // Check for duplicates BEFORE attempting to create
    const duplicate = await prisma.semester.findFirst({
      where: {
        academicYearId,
        name: name.trim(),
        programType,
      },
    });

    if (duplicate) {
      const baseName = programType === 'SHORT_PROGRAM' ? 'Term' : 'Semester';
      res.status(409).json({ 
        error: `${baseName} "${name.trim()}" already exists for this academic year and program type. Please use a different name.`,
        code: 'DUPLICATE_PERIOD_NAME',
      });
      return;
    }

    const regStart = registrationStart ? new Date(registrationStart) : new Date(startDate);
    const regEnd = registrationEnd ? new Date(registrationEnd) : new Date(new Date(startDate).getTime() + 14 * 86400000);
    const addDrop = addDropDeadline ? new Date(addDropDeadline) : new Date(new Date(startDate).getTime() + 21 * 86400000);

    const created = await prisma.$transaction(async tx => {
      if (isCurrent) {
        await tx.semester.updateMany({
          where: { programType, isCurrent: true },
          data: { isCurrent: false },
        });
      }

      return tx.semester.create({
        data: {
          academicYearId,
          name: name.trim(),
          programType,
          termOrder,
          durationWeeks: durationWeeks ?? (programType === 'SHORT_PROGRAM' ? 12 : 16),
          startDate: new Date(startDate),
          endDate: new Date(endDate),
          registrationStart: regStart,
          registrationEnd: regEnd,
          addDropDeadline: addDrop,
          isCurrent,
        },
        include: { academicYear: { select: { id: true, name: true } } },
      });
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'CALENDAR_EVENT_CREATED',
        entityType: 'Semester',
        entityId: created.id,
        description: `Created ${programType} academic period: ${created.name} (${created.academicYear.name})`,
      },
    });

    ok(res, created, 201);
  } catch (e) { fail(res, e, 400); }
});

// PATCH /api/registrar/academic-periods/:id — configure period details and dates
router.patch('/academic-periods/:id', async (req: AuthRequest, res) => {
  try {
    const periodId = pid(req);
    const schema = z.object({
      name: z.string().min(1).optional(),
      termOrder: z.number().int().min(1).optional(),
      durationWeeks: z.number().int().min(1).optional(),
      startDate: z.string().datetime().optional(),
      endDate: z.string().datetime().optional(),
      registrationStart: z.string().datetime().optional(),
      registrationEnd: z.string().datetime().optional(),
      addDropDeadline: z.string().datetime().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.semester.findUnique({ where: { id: periodId } });
    if (!existing) {
      res.status(404).json({ error: 'Academic period not found' });
      return;
    }

    if (parsed.data.name && existing.programType === 'SHORT_PROGRAM' && parsed.data.name.toLowerCase().includes('semester')) {
      res.status(400).json({ error: 'Short Program periods must be designated as "Term", never "Semester".' });
      return;
    }

    const updated = await prisma.semester.update({
      where: { id: periodId },
      data: {
        ...(parsed.data.name && { name: parsed.data.name.trim() }),
        ...(parsed.data.termOrder != null && { termOrder: parsed.data.termOrder }),
        ...(parsed.data.durationWeeks != null && { durationWeeks: parsed.data.durationWeeks }),
        ...(parsed.data.startDate && { startDate: new Date(parsed.data.startDate) }),
        ...(parsed.data.endDate && { endDate: new Date(parsed.data.endDate) }),
        ...(parsed.data.registrationStart && { registrationStart: new Date(parsed.data.registrationStart) }),
        ...(parsed.data.registrationEnd && { registrationEnd: new Date(parsed.data.registrationEnd) }),
        ...(parsed.data.addDropDeadline && { addDropDeadline: new Date(parsed.data.addDropDeadline) }),
      },
      include: { academicYear: { select: { id: true, name: true } } },
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'CALENDAR_EVENT_UPDATED',
        entityType: 'Semester',
        entityId: periodId,
        description: `Updated academic period: ${updated.name}`,
      },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// POST /api/registrar/academic-periods/:id/open — set period active/current and reopen
router.post('/academic-periods/:id/open', async (req: AuthRequest, res) => {
  try {
    const periodId = pid(req);
    const target = await prisma.semester.findUnique({ where: { id: periodId } });
    if (!target) {
      res.status(404).json({ error: 'Academic period not found' });
      return;
    }

    const updated = await prisma.$transaction(async tx => {
      // Mark other periods of the same programType as not current
      await tx.semester.updateMany({
        where: { programType: target.programType, isCurrent: true },
        data: { isCurrent: false },
      });

      // Set target period as active and open
      return tx.semester.update({
        where: { id: periodId },
        data: {
          isCurrent: true,
          isClosed: false,
          closedAt: null,
          closedBy: null,
        },
        include: { academicYear: { select: { id: true, name: true } } },
      });
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'CALENDAR_EVENT_UPDATED',
        entityType: 'Semester',
        entityId: periodId,
        description: `Opened and set as current period: ${updated.name} (${updated.programType})`,
      },
    });

    ok(res, { message: `Academic period ${updated.name} is now open and active.`, period: updated });
  } catch (e) { fail(res, e, 400); }
});

// POST /api/registrar/academic-periods/:id/close — close period and preserve all records
router.post('/academic-periods/:id/close', async (req: AuthRequest, res) => {
  try {
    const periodId = pid(req);
    const target = await prisma.semester.findUnique({ where: { id: periodId } });
    if (!target) {
      res.status(404).json({ error: 'Academic period not found' });
      return;
    }

    const updated = await prisma.semester.update({
      where: { id: periodId },
      data: {
        isClosed: true,
        closedAt: new Date(),
        closedBy: req.user!.userId,
      },
      include: { academicYear: { select: { id: true, name: true } } },
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'CALENDAR_EVENT_UPDATED',
        entityType: 'Semester',
        entityId: periodId,
        description: `Closed academic period: ${updated.name} (${updated.programType}). All student records and GPAs preserved.`,
      },
    });

    ok(res, { message: `Academic period ${updated.name} closed successfully. All historical records are locked and preserved.`, period: updated });
  } catch (e) { fail(res, e, 400); }
});

// POST /api/registrar/academic-periods/:id/reopen — reopen closed period for authorized edits
router.post('/academic-periods/:id/reopen', async (req: AuthRequest, res) => {
  try {
    const periodId = pid(req);
    const target = await prisma.semester.findUnique({ where: { id: periodId } });
    if (!target) {
      res.status(404).json({ error: 'Academic period not found' });
      return;
    }

    const updated = await prisma.semester.update({
      where: { id: periodId },
      data: {
        isClosed: false,
        closedAt: null,
        closedBy: null,
      },
      include: { academicYear: { select: { id: true, name: true } } },
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'CALENDAR_EVENT_UPDATED',
        entityType: 'Semester',
        entityId: periodId,
        description: `Reopened academic period: ${updated.name} (${updated.programType})`,
      },
    });

    ok(res, { message: `Academic period ${updated.name} reopened successfully.`, period: updated });
  } catch (e) { fail(res, e, 400); }
});
// ══════════════════════════════════════════════════════════════════════════════
router.get('/reports/enrollments', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    ok(res, await reports.getEnrollmentReport({
      academicYearId: qp.academicYearId, semesterId: qp.semesterId,
      departmentId: qp.departmentId, programId: qp.programId,
      programType: qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined,
    }));
  } catch (e) { fail(res, e); }
});

router.get('/reports/admissions', async (req: AuthRequest, res) => {
  try {
    const programType = req.query.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;
    ok(res, await reports.getAdmissionsReport(programType));
  } catch (e) { fail(res, e); }
});

router.get('/reports/graduation', async (req: AuthRequest, res) => {
  try {
    const programType = req.query.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;
    ok(res, await reports.getGraduationReport(programType));
  } catch (e) { fail(res, e); }
});

router.get('/reports/course-utilization', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    ok(res, await reports.getCourseUtilizationReport(qp.semesterId, qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined));
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// TIMETABLE (dedicated endpoints)
// ══════════════════════════════════════════════════════════════════════════════

/** GET /timetable — list slots, filtered by semester / room / instructor / status */
router.get('/timetable', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const where: any = { status: { in: ['PUBLISHED', 'DRAFT'] } };
    const courseOfferingWhere: any = {};
    if (qp.semesterId)   courseOfferingWhere.semesterId = qp.semesterId;
    if (qp.programType)  courseOfferingWhere.programType = qp.programType;
    if (Object.keys(courseOfferingWhere).length > 0) {
      where.courseOffering = courseOfferingWhere;
    }
    if (qp.roomId)       where.roomId = qp.roomId;
    if (qp.instructorId) where.instructorId = qp.instructorId;
    if (qp.status)       where.status = qp.status;  // allow explicit override

    const slots = await prisma.timetableSlot.findMany({
      where,
      include: {
        courseOffering: {
          include: {
            course: { select: { code: true, name: true } },
            semester: { include: { academicYear: { select: { name: true } } } },
            instructor: { include: { user: { select: { fullName: true } } } },
          },
        },
        room: { select: { building: true, name: true, capacity: true, roomType: true } },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
    ok(res, slots);
  } catch (e) { fail(res, e); }
});

/** GET /timetable/conflicts — detect room and time-overlap conflicts in a semester */
router.get('/timetable/conflicts', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const semesterId = qp.semesterId;
    const programType = qp.programType;
    const courseOfferingWhere: any = {};
    if (semesterId) courseOfferingWhere.semesterId = semesterId;
    if (programType) courseOfferingWhere.programType = programType;

    // Use the service overlap-aware logic rather than the old raw SQL exact-match query
    const slots = await prisma.timetableSlot.findMany({
      where: {
        status: { in: ['PUBLISHED', 'DRAFT'] },
        ...(Object.keys(courseOfferingWhere).length > 0 ? { courseOffering: courseOfferingWhere } : {}),
      },
      include: {
        courseOffering: {
          include: { course: { select: { code: true } } },
        },
        room: { select: { building: true, name: true } },
      },
    });

    const conflicts: {
      type: 'ROOM' | 'INSTRUCTOR';
      dayOfWeek: number;
      slotA: { id: string; courseCode: string; startTime: string; endTime: string };
      slotB: { id: string; courseCode: string; startTime: string; endTime: string };
      resource: string;
    }[] = [];

    function toMin(t: string) {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    }
    function overlaps(a: typeof slots[0], b: typeof slots[0]) {
      return (
        a.dayOfWeek === b.dayOfWeek &&
        toMin(a.startTime) < toMin(b.endTime) &&
        toMin(a.endTime) > toMin(b.startTime)
      );
    }

    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i], b = slots[j];
        if (!overlaps(a, b)) continue;
        if (a.roomId && b.roomId && a.roomId === b.roomId) {
          conflicts.push({
            type: 'ROOM',
            dayOfWeek: a.dayOfWeek,
            slotA: { id: a.id, courseCode: a.courseOffering.course.code, startTime: a.startTime, endTime: a.endTime },
            slotB: { id: b.id, courseCode: b.courseOffering.course.code, startTime: b.startTime, endTime: b.endTime },
            resource: `${a.room?.building ?? ''} ${a.room?.name ?? ''}`.trim(),
          });
        }
        if (a.instructorId && b.instructorId && a.instructorId === b.instructorId) {
          conflicts.push({
            type: 'INSTRUCTOR',
            dayOfWeek: a.dayOfWeek,
            slotA: { id: a.id, courseCode: a.courseOffering.course.code, startTime: a.startTime, endTime: a.endTime },
            slotB: { id: b.id, courseCode: b.courseOffering.course.code, startTime: b.startTime, endTime: b.endTime },
            resource: a.instructorId,
          });
        }
      }
    }

    ok(res, conflicts);
  } catch (e) { fail(res, e); }
});

/** POST /timetable/check-conflicts — frontend pre-flight conflict check without saving */
router.post('/timetable/check-conflicts', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      semesterId:        z.string().uuid(),
      roomId:            z.string().uuid().nullable().optional(),
      instructorId:      z.string().uuid().nullable().optional(),
      excludeOfferingId: z.string().uuid().optional(),
      timetables: z.array(z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime:   z.string().regex(/^\d{2}:\d{2}$/),
      })).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }
    const conflicts = await offerings.checkConflicts(parsed.data);
    ok(res, { conflicts, hasConflicts: conflicts.length > 0 });
  } catch (e) { fail(res, e, 400); }
});

/** POST /timetable — create a single timetable slot with full overlap conflict detection */
router.post('/timetable', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      courseOfferingId: z.string().uuid(),
      dayOfWeek:  z.number().int().min(0).max(6),
      startTime:  z.string().regex(/^\d{2}:\d{2}$/),
      endTime:    z.string().regex(/^\d{2}:\d{2}$/),
      roomId:     z.string().uuid().optional(),
      instructorId: z.string().uuid().optional(),
      status:     z.enum(['DRAFT', 'PUBLISHED']).optional().default('PUBLISHED'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { courseOfferingId, dayOfWeek, startTime, endTime, roomId, instructorId, status } = parsed.data;
    const offering = await prisma.courseOffering.findUnique({ where: { id: courseOfferingId } });
    if (!offering) { res.status(404).json({ error: 'Course offering not found' }); return; }

    // Full overlap-aware conflict check
    const conflicts = await offerings.checkConflicts({
      semesterId:   offering.semesterId,
      roomId:       roomId ?? null,
      instructorId: instructorId ?? null,
      excludeOfferingId: courseOfferingId,
      timetables:   [{ dayOfWeek, startTime, endTime }],
    });
    if (conflicts.length) {
      // Broadcast conflict notification to timetable room so other registrar tabs see it
      broadcastTimetableConflict({
        semesterId: offering.semesterId,
        conflicts,
        context: { dayOfWeek, startTime, endTime, roomId, instructorId },
      });
      res.status(409).json({ error: 'Schedule conflict detected', conflicts });
      return;
    }

    const slot = await prisma.timetableSlot.create({
      data: { courseOfferingId, dayOfWeek, startTime, endTime, roomId, instructorId, status },
    });
    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId, action: 'TIMETABLE_CREATED',
        entityType: 'TimetableSlot', entityId: slot.id,
        description: `Timetable slot created for offering ${courseOfferingId}`,
      },
    });

    // Broadcast to all clients watching this semester
    broadcastTimetableCreated({
      semesterId: offering.semesterId,
      slot: {
        id: slot.id, courseOfferingId, dayOfWeek,
        startTime, endTime,
        roomId: slot.roomId, instructorId: slot.instructorId,
        status: slot.status,
      },
    });

    ok(res, slot, 201);
  } catch (e) { fail(res, e, 400); }
});

/** PATCH /timetable/:id — update a slot (reschedule, change room/instructor, change status) */
router.patch('/timetable/:id', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      dayOfWeek:    z.number().int().min(0).max(6).optional(),
      startTime:    z.string().regex(/^\d{2}:\d{2}$/).optional(),
      endTime:      z.string().regex(/^\d{2}:\d{2}$/).optional(),
      roomId:       z.string().uuid().nullable().optional(),
      instructorId: z.string().uuid().nullable().optional(),
      status:       z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED', 'COMPLETED']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.timetableSlot.findUnique({
      where: { id: pid(req) },
      include: { courseOffering: { select: { semesterId: true } } },
    });
    if (!existing) { res.status(404).json({ error: 'Timetable slot not found' }); return; }

    // If rescheduling (day or time changed) re-run conflict detection
    const newDay   = parsed.data.dayOfWeek   ?? existing.dayOfWeek;
    const newStart = parsed.data.startTime   ?? existing.startTime;
    const newEnd   = parsed.data.endTime     ?? existing.endTime;
    const newRoom  = parsed.data.roomId      !== undefined ? parsed.data.roomId  : existing.roomId;
    const newInstr = parsed.data.instructorId !== undefined ? parsed.data.instructorId : existing.instructorId;
    const isRescheduling =
      newDay !== existing.dayOfWeek || newStart !== existing.startTime || newEnd !== existing.endTime;

    if (isRescheduling) {
      const conflicts = await offerings.checkConflicts({
        semesterId:        existing.courseOffering.semesterId,
        roomId:            newRoom,
        instructorId:      newInstr,
        excludeOfferingId: existing.courseOfferingId,
        timetables:        [{ dayOfWeek: newDay, startTime: newStart, endTime: newEnd }],
      });
      if (conflicts.length) {
        broadcastTimetableConflict({
          semesterId: existing.courseOffering.semesterId,
          conflicts,
          context: { dayOfWeek: newDay, startTime: newStart, endTime: newEnd, roomId: newRoom, instructorId: newInstr },
        });
        res.status(409).json({ error: 'Schedule conflict detected', conflicts });
        return;
      }
    }

    const updated = await prisma.timetableSlot.update({
      where: { id: pid(req) },
      data: {
        ...(parsed.data.dayOfWeek    !== undefined && { dayOfWeek:    parsed.data.dayOfWeek }),
        ...(parsed.data.startTime    !== undefined && { startTime:    parsed.data.startTime }),
        ...(parsed.data.endTime      !== undefined && { endTime:      parsed.data.endTime }),
        ...(parsed.data.roomId       !== undefined && { roomId:       parsed.data.roomId }),
        ...(parsed.data.instructorId !== undefined && { instructorId: parsed.data.instructorId }),
        ...(parsed.data.status       !== undefined && { status:       parsed.data.status }),
      },
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId, action: 'TIMETABLE_UPDATED',
        entityType: 'TimetableSlot', entityId: pid(req),
        description: `Timetable slot ${pid(req)} updated`,
      },
    });

    broadcastTimetableUpdated({
      semesterId: existing.courseOffering.semesterId,
      slot: {
        id: updated.id, courseOfferingId: updated.courseOfferingId,
        dayOfWeek: updated.dayOfWeek, startTime: updated.startTime, endTime: updated.endTime,
        roomId: updated.roomId, instructorId: updated.instructorId,
        status: updated.status,
      },
    });

    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

/** DELETE /timetable/:id — soft-cancel (status → CANCELLED) rather than hard delete */
router.delete('/timetable/:id', async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.timetableSlot.findUnique({
      where: { id: pid(req) },
      include: { courseOffering: { select: { semesterId: true } } },
    });
    if (!existing) { res.status(404).json({ error: 'Timetable slot not found' }); return; }

    // Soft-cancel: preserve history for attendance and academic records
    await prisma.timetableSlot.update({
      where: { id: pid(req) },
      data: { status: 'CANCELLED' },
    });
    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId, action: 'TIMETABLE_DELETED',
        entityType: 'TimetableSlot', entityId: pid(req),
        description: 'Timetable slot cancelled (soft delete)',
      },
    });

    broadcastTimetableDeleted({
      semesterId: existing.courseOffering.semesterId,
      slotId: pid(req),
      courseOfferingId: existing.courseOfferingId,
    });

    ok(res, { success: true });
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// GRADE SCALE — registrar manages letter grades and their point values
// ══════════════════════════════════════════════════════════════════════════════

router.get('/grade-scale', async (_req, res) => {
  try {
    const scales = await prisma.gradeScale.findMany({
      orderBy: { displayOrder: 'asc' },
    });
    ok(res, scales);
  } catch (e) { fail(res, e); }
});

router.post('/grade-scale', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      letterGrade:  z.string().min(1).max(5).toUpperCase(),
      gradePoints:  z.number().min(0).max(5),
      description:  z.string().max(100).optional(),
      isPassing:    z.boolean().optional(),
      displayOrder: z.number().int().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const existing = await prisma.gradeScale.findUnique({ where: { letterGrade: parsed.data.letterGrade } });
    if (existing) { res.status(409).json({ error: `Grade "${parsed.data.letterGrade}" already exists. Use PATCH to update.` }); return; }

    ok(res, await prisma.gradeScale.create({ data: parsed.data }), 201);
  } catch (e) { fail(res, e, 400); }
});

router.patch('/grade-scale/:id', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      gradePoints:  z.number().min(0).max(5).optional(),
      description:  z.string().max(100).optional(),
      isPassing:    z.boolean().optional(),
      isActive:     z.boolean().optional(),
      displayOrder: z.number().int().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() }); return; }

    const updated = await prisma.gradeScale.update({
      where: { id: pid(req) },
      data: parsed.data,
    });
    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

router.delete('/grade-scale/:id', async (req: AuthRequest, res) => {
  try {
    // Soft-delete via isActive rather than hard delete to preserve historical data integrity
    const updated = await prisma.gradeScale.update({
      where: { id: pid(req) },
      data: { isActive: false },
    });
    ok(res, updated);
  } catch (e) { fail(res, e, 400); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ONBOARDINGS — view-only list of all student onboarding registrations
// ══════════════════════════════════════════════════════════════════════════════
// ONBOARDINGS — Students awaiting payment verification (NOT yet in Admissions)
// ══════════════════════════════════════════════════════════════════════════════

router.get('/onboardings', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const { page, limit } = pageParams(qp);
    const skip = (page - 1) * limit;

    // Query students who have NOT been payment-verified by Finance Officer
    // These are students still in the onboarding stage
    const searchFilter: any = qp.search ? {
      OR: [
        { fullName: { contains: qp.search, mode: 'insensitive' } },
        { email:    { contains: qp.search, mode: 'insensitive' } },
        { phone:    { contains: qp.search, mode: 'insensitive' } },
      ],
    } : {};

    const programType = qp.programType as 'TVET' | 'SHORT_PROGRAM' | undefined;
    // Program filter: students of the selected program, plus students who have
    // not chosen a program yet (they belong to neither, so they stay visible).
    // Without a filter: every student not yet Finance-verified.
    const programFilter: any = {
      OR: [
        { studentProfile: programType
            ? { programType, paymentVerifiedByFinance: false }
            : { paymentVerifiedByFinance: false } },
        ...(programType ? [{ studentProfile: { programType: null, paymentVerifiedByFinance: false } }] : []),
        { studentProfile: { is: null } },
      ],
    };
    // AND keeps the search OR and the program OR from overwriting each other.
    const where: any = {
      role: 'STUDENT',
      AND: [searchFilter, programFilter],
    };

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where, skip, take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id:        true,
          fullName:  true,
          email:     true,
          phone:     true,
          createdAt: true,
          studentProfile: {
            select: {
              registrationFeePaid:      true,
              registrationFeePaidAt:    true,
              departmentSelected:       true,
              paymentVerifiedByFinance:  true,
              paymentVerifiedAt:        true,
              notifiedByRegistrar:      true,
              notifiedAt:               true,
              notifiedBy:               true,
              selectedDepartmentId:     true,
              program:                  true,
              programType:              true,
              shortProgramDuration:     true,
              matricResult:             true,
              ministryResult:           true,
              transcriptUrl:            true,
              profilePictureUrl:        true,
              nationalId:               true,
              createdAt:                true,
              selectedDepartment: { select: { id: true, name: true, code: true } },
            },
          },
        },
      }),
    ]);

    // Normalise shape
    const onboardings = users.map(u => ({
      userId:                   u.id,
      registrationFeePaid:      u.studentProfile?.registrationFeePaid      ?? false,
      registrationFeePaidAt:    u.studentProfile?.registrationFeePaidAt    ?? null,
      departmentSelected:       u.studentProfile?.departmentSelected        ?? false,
      paymentVerifiedByFinance:  u.studentProfile?.paymentVerifiedByFinance ?? false,
      paymentVerifiedAt:        u.studentProfile?.paymentVerifiedAt         ?? null,
      notifiedByRegistrar:      u.studentProfile?.notifiedByRegistrar       ?? false,
      notifiedAt:               u.studentProfile?.notifiedAt                ?? null,
      notifiedBy:               u.studentProfile?.notifiedBy                ?? null,
      selectedDepartmentId:     u.studentProfile?.selectedDepartmentId      ?? null,
      program:                  u.studentProfile?.program                   ?? null,
      programType:              u.studentProfile?.programType               ?? null,
      shortProgramDuration:     u.studentProfile?.shortProgramDuration      ?? null,
      matricResult:             u.studentProfile?.matricResult              ?? null,
      ministryResult:           u.studentProfile?.ministryResult            ?? null,
      transcriptUrl:            u.studentProfile?.transcriptUrl             ?? null,
      profilePictureUrl:        u.studentProfile?.profilePictureUrl         ?? null,
      nationalId:               u.studentProfile?.nationalId                ?? null,
      createdAt:                u.studentProfile?.createdAt ?? u.createdAt,
      user:  { id: u.id, fullName: u.fullName, email: u.email, phone: u.phone, createdAt: u.createdAt },
      selectedDepartment: u.studentProfile?.selectedDepartment ?? null,
    }));

    ok(res, { total, page, limit, totalPages: Math.ceil(total / limit), onboardings });
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/onboardings/:userId/notify
// Notify a student to complete registration payment
router.post('/onboardings/:userId/notify', async (req: AuthRequest, res) => {
  try {
    const userId = pid(req, 'userId');
    const registrarId = req.user!.userId;

    // Check if student exists
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { studentProfile: true },
    });

    if (!user || user.role !== 'STUDENT') {
      res.status(404).json({ error: 'Student not found' });
      return;
    }

    // Onboarding students: remind them to finish registration.
    // Finance-verified (Admissions) students: remind them only if their
    // profile still has missing information.
    const isVerified    = !!user.studentProfile?.paymentVerifiedByFinance;
    const missingFields = getMissingFieldLabels(user.studentProfile as any);
    if (isVerified && missingFields.length === 0) {
      res.status(400).json({ error: 'This student\'s profile is already complete — nothing to remind them about.' });
      return;
    }

    // Check if recently notified (prevent spam - max once per 24 hours)
    if (user.studentProfile?.notifiedAt) {
      const hoursSinceNotified = (Date.now() - new Date(user.studentProfile.notifiedAt).getTime()) / (1000 * 60 * 60);
      if (hoursSinceNotified < 24) {
        res.status(400).json({ 
          error: 'Student was recently notified. Please wait 24 hours before sending another notification.',
          lastNotifiedAt: user.studentProfile.notifiedAt,
        });
        return;
      }
    }

    // Update student profile with notification tracking
    const updated = await prisma.studentProfile.upsert({
      where: { userId },
      create: {
        userId,
        notifiedByRegistrar: true,
        notifiedAt: new Date(),
        notifiedBy: registrarId,
      },
      update: {
        notifiedByRegistrar: true,
        notifiedAt: new Date(),
        notifiedBy: registrarId,
      },
    });

    // Create notification for student
    const { createNotification } = await import('../services/notificationService');
    await createNotification({
      userId,
      title: 'Registrar notified you to finish your profile',
      message: isVerified
        ? `The Registrar notified you to finish your profile. Please add the missing information: ${missingFields.join(', ')}.`
        : `The Registrar notified you to finish your profile. Please complete your profile, select your department and pay the registration fee so your admission can be processed.`,
      type: 'REGISTRATION_REMINDER',
      actionTab: 'onboarding',
      entityType: 'StudentProfile',
      entityId: updated.id,
    });

    ok(res, {
      success: true,
      message: 'Student notified successfully',
      notifiedAt: updated.notifiedAt,
    });
  } catch (e) {
    console.error('[Notify Student] Error:', e);
    fail(res, e);
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// ADMISSIONS-READY — students whose payment was verified by Finance Officer
// ══════════════════════════════════════════════════════════════════════════════

router.get('/admissions-ready', async (req: AuthRequest, res) => {
  try {
    const qp = q(req);
    const { page, limit } = pageParams(qp);
    const skip = (page - 1) * limit;

    const where: any = { paymentVerifiedByFinance: true };
    if (qp.programType) where.programType = qp.programType;
    if (qp.search) {
      where.user = {
        OR: [
          { fullName: { contains: qp.search, mode: 'insensitive' } },
          { email:    { contains: qp.search, mode: 'insensitive' } },
          { phone:    { contains: qp.search, mode: 'insensitive' } },
        ],
      };
    }

    const [total, profiles] = await Promise.all([
      prisma.studentProfile.count({ where }),
      prisma.studentProfile.findMany({
        where, skip, take: limit,
        orderBy: { paymentVerifiedAt: 'desc' },
        select: {
          userId:                   true,
          registrationFeePaid:      true,
          registrationFeePaidAt:    true,
          departmentSelected:       true,
          paymentVerifiedByFinance:  true,
          paymentVerifiedAt:        true,
          paymentVerifiedByUserId:  true,
          selectedDepartmentId:     true,
          createdAt:                true,
          user: { select: { id: true, fullName: true, email: true, phone: true, createdAt: true } },
          selectedDepartment: { select: { id: true, name: true, code: true } },
        },
      }),
    ]);

    ok(res, { total, page, limit, totalPages: Math.ceil(total / limit), admissions: profiles });
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// GRADE PORTAL & GRADE PUBLICATION AUTHORITY
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/registrar/grade-portal
router.get('/grade-portal', async (_req, res) => {
  try {
    const portal = await prisma.gradePortalSetting.upsert({
      where: { id: 'default' },
      create: { id: 'default', isOpen: false },
      update: {},
    });
    ok(res, portal);
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-portal/toggle
router.post('/grade-portal/toggle', async (req: AuthRequest, res) => {
  try {
    const current = await prisma.gradePortalSetting.upsert({
      where: { id: 'default' },
      create: { id: 'default', isOpen: false },
      update: {},
    });

    const targetOpen = req.body?.isOpen !== undefined ? Boolean(req.body.isOpen) : !current.isOpen;
    const now = new Date();
    const userId = req.user!.userId;

    const updated = await prisma.$transaction(async tx => {
      const setting = await tx.gradePortalSetting.update({
        where: { id: 'default' },
        data: targetOpen
          ? { isOpen: true, openedAt: now, openedBy: userId }
          : { isOpen: false, closedAt: now, closedBy: userId },
      });

      // When opening Grade Portal, officially publish all SUBMITTED grades
      if (targetOpen) {
        await tx.courseGrade.updateMany({
          where: { status: 'SUBMITTED' },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
      }

      await tx.registrarAuditLog.create({
        data: {
          userId,
          action: targetOpen ? 'ANNOUNCEMENT_PUBLISHED' : 'ANNOUNCEMENT_ARCHIVED',
          entityType: 'GradePortal',
          entityId: 'default',
          description: targetOpen
            ? 'Grade Portal opened. All submitted course grades are officially published to students.'
            : 'Grade Portal closed.',
        },
      });

      return setting;
    });

    ok(res, {
      success: true,
      isOpen: updated.isOpen,
      message: updated.isOpen
        ? 'Grade Portal is now OPEN. Submitted grades are published to students.'
        : 'Grade Portal is now CLOSED.',
      setting: updated,
    });
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-portal/open
router.post('/grade-portal/open', async (req: AuthRequest, res) => {
  req.body = { isOpen: true };
  try {
    const current = await prisma.gradePortalSetting.upsert({
      where: { id: 'default' },
      create: { id: 'default', isOpen: false },
      update: {},
    });
    const now = new Date();
    const userId = req.user!.userId;

    const updated = await prisma.$transaction(async tx => {
      const setting = await tx.gradePortalSetting.update({
        where: { id: 'default' },
        data: { isOpen: true, openedAt: now, openedBy: userId },
      });

      await tx.courseGrade.updateMany({
        where: { status: 'SUBMITTED' },
        data: { status: 'PUBLISHED', publishedAt: now },
      });

      await tx.registrarAuditLog.create({
        data: {
          userId,
          action: 'ANNOUNCEMENT_PUBLISHED',
          entityType: 'GradePortal',
          entityId: 'default',
          description: 'Grade Portal opened. All submitted course grades are officially published to students.',
        },
      });

      return setting;
    });

    ok(res, { success: true, isOpen: true, setting: updated });
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-portal/close
router.post('/grade-portal/close', async (req: AuthRequest, res) => {
  try {
    const now = new Date();
    const userId = req.user!.userId;

    const updated = await prisma.$transaction(async tx => {
      const setting = await tx.gradePortalSetting.update({
        where: { id: 'default' },
        data: { isOpen: false, closedAt: now, closedBy: userId },
      });

      await tx.registrarAuditLog.create({
        data: {
          userId,
          action: 'ANNOUNCEMENT_ARCHIVED',
          entityType: 'GradePortal',
          entityId: 'default',
          description: 'Grade Portal closed.',
        },
      });

      return setting;
    });

    ok(res, { success: true, isOpen: false, setting: updated });
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/students/:id/academic-record
router.get('/students/:id/academic-record', async (req: AuthRequest, res) => {
  try {
    const studentId = pid(req);
    const data = await getGradeHistory(studentId, true);
    ok(res, data);
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/submitted-grades
router.get('/submitted-grades', async (_req: AuthRequest, res) => {
  try {
    const offeringsWithGrades = await prisma.courseOffering.findMany({
      where: {
        enrollments: {
          some: {
            grade: { isNot: null },
          },
        },
      },
      include: {
        course: { select: { id: true, code: true, name: true, creditHours: true, ects: true } },
        semester: { include: { academicYear: true } },
        instructor: { include: { user: { select: { fullName: true } } } },
        enrollments: {
          where: { status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.FORCE_ADDED] } },
          include: {
            grade: true,
            studentRecord: { include: { user: { select: { fullName: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const result = offeringsWithGrades.map(o => {
      const grades = o.enrollments.map(e => e.grade).filter(Boolean);
      const totalStudents = o.enrollments.length;
      const gradedCount = grades.length;
      const submittedCount = grades.filter(g => g?.status === 'SUBMITTED' || g?.status === 'PUBLISHED').length;
      const publishedCount = grades.filter(g => g?.status === 'PUBLISHED').length;

      let status = 'DRAFT';
      if (publishedCount > 0 && publishedCount === gradedCount) status = 'PUBLISHED';
      else if (submittedCount > 0) status = 'SUBMITTED';

      return {
        offeringId: o.id,
        courseCode: o.course.code,
        courseName: o.course.name,
        creditHours: o.course.creditHours,
        ects: o.course.ects,
        section: o.section,
        semester: `${o.semester.name} (${o.semester.academicYear.name})`,
        instructorName: o.instructor?.user.fullName ?? 'TBA',
        totalStudents,
        gradedCount,
        submittedCount,
        publishedCount,
        status,
        students: o.enrollments.map(e => ({
          enrollmentId: e.id,
          studentRecordId: e.studentRecordId,
          studentName: e.studentRecord.user.fullName,
          studentId: e.studentRecord.studentId,
          grade: e.grade ? {
            id: e.grade.id,
            creditHours: e.grade.creditHours,
            ects: e.grade.ects,
            finalMark: e.grade.finalMark,
            letterGrade: e.grade.letterGrade,
            gradePoints: e.grade.gradePoints,
            qualityPoints: e.grade.qualityPoints,
            status: e.grade.status,
            submittedAt: e.grade.submittedAt,
          } : null,
        })),
      };
    });

    ok(res, result);
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/offerings/:offeringId/publish-grades
router.post('/offerings/:offeringId/publish-grades', async (req: AuthRequest, res) => {
  try {
    const offeringId = pid(req, 'offeringId');
    const now = new Date();

    const updated = await prisma.courseGrade.updateMany({
      where: {
        enrollment: { courseOfferingId: offeringId },
        status: { in: ['SUBMITTED', 'DRAFT'] },
      },
      data: {
        status: 'PUBLISHED',
        publishedAt: now,
      },
    });

    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'TRANSCRIPT_GENERATED',
        entityType: 'CourseOffering',
        entityId: offeringId,
        description: `Officially published ${updated.count} grades for offering ${offeringId}`,
      },
    });

    ok(res, { success: true, publishedCount: updated.count, publishedAt: now });
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// GRADE MANAGEMENT (Registrar Department-based Student Grades & Independent Toggles)
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/registrar/grade-management/departments?programType=
router.get('/grade-management/departments', async (req: AuthRequest, res) => {
  try {
    const { getDepartmentGradeCards } = await import('../services/registrar/gradeManagementService');
    const programType = req.query.programType as ('TVET' | 'SHORT_PROGRAM') | undefined;
    ok(res, await getDepartmentGradeCards(programType));
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/grade-management/departments/:deptId/grades?programType=
router.get('/grade-management/departments/:deptId/grades', async (req: AuthRequest, res) => {
  try {
    const { getDepartmentGrades } = await import('../services/registrar/gradeManagementService');
    const deptId = pid(req, 'deptId');
    const programType = req.query.programType as ('TVET' | 'SHORT_PROGRAM') | undefined;
    ok(res, await getDepartmentGrades(deptId, programType));
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/grade-management/students/:studentRecordId
router.get('/grade-management/students/:studentRecordId', async (req: AuthRequest, res) => {
  try {
    const { getStudentGradeDetail } = await import('../services/registrar/gradeManagementService');
    const studentRecordId = pid(req, 'studentRecordId');
    ok(res, await getStudentGradeDetail(studentRecordId));
  } catch (e) { fail(res, e); }
});

// GET /api/registrar/grade-management/departments/:deptId/submission-status?programType=
router.get('/grade-management/departments/:deptId/submission-status', async (req: AuthRequest, res) => {
  try {
    const { getCourseSubmissionStatus } = await import('../services/registrar/gradeManagementService');
    const deptId = pid(req, 'deptId');
    const programType = req.query.programType as ('TVET' | 'SHORT_PROGRAM') | undefined;
    ok(res, await getCourseSubmissionStatus(deptId, programType));
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-management/offerings/:offeringId/publish
router.post('/grade-management/offerings/:offeringId/publish', async (req: AuthRequest, res) => {
  try {
    const { publishOfferingGrades } = await import('../services/registrar/gradeManagementService');
    const offeringId = pid(req, 'offeringId');
    ok(res, await publishOfferingGrades(offeringId, req.user!.userId));
  } catch (e) { fail(res, e); }
});

// ── Grade Editing Setting (Controls teacher editing) ──────────────────────────
// GET /api/registrar/grade-editing
router.get('/grade-editing', async (req: AuthRequest, res) => {
  try {
    const { getGradeEditingStatus } = await import('../services/registrar/gradeManagementService');
    ok(res, await getGradeEditingStatus());
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-editing/open
router.post('/grade-editing/open', async (req: AuthRequest, res) => {
  try {
    const { setGradeEditingStatus } = await import('../services/registrar/gradeManagementService');
    ok(res, await setGradeEditingStatus(true, req.user!.userId));
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-editing/close
router.post('/grade-editing/close', async (req: AuthRequest, res) => {
  try {
    const { setGradeEditingStatus } = await import('../services/registrar/gradeManagementService');
    ok(res, await setGradeEditingStatus(false, req.user!.userId));
  } catch (e) { fail(res, e); }
});

// ── Grade Portal Setting (Controls student grade visibility) ─────────────────
// GET /api/registrar/grade-portal
router.get('/grade-portal', async (req: AuthRequest, res) => {
  try {
    const { getGradePortalStatus } = await import('../services/registrar/gradeManagementService');
    ok(res, await getGradePortalStatus());
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-portal/open
router.post('/grade-portal/open', async (req: AuthRequest, res) => {
  try {
    const { setGradePortalStatus } = await import('../services/registrar/gradeManagementService');
    ok(res, await setGradePortalStatus(true, req.user!.userId));
  } catch (e) { fail(res, e); }
});

// POST /api/registrar/grade-portal/close
router.post('/grade-portal/close', async (req: AuthRequest, res) => {
  try {
    const { setGradePortalStatus } = await import('../services/registrar/gradeManagementService');
    ok(res, await setGradePortalStatus(false, req.user!.userId));
  } catch (e) { fail(res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// NOTIFICATIONS  (Registrar inbox — generic Notification table, userId-scoped)
// ══════════════════════════════════════════════════════════════════════════════

// GET  /api/registrar/notifications?page&limit&unreadOnly
router.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const { listNotifications } = await import('../services/notificationService');
    const qp = req.query as Record<string, string>;
    ok(res, await listNotifications({
      userId:     req.user!.userId,
      page:       qp.page       ? parseInt(qp.page,  10) : 1,
      limit:      qp.limit      ? parseInt(qp.limit, 10) : 20,
      unreadOnly: qp.unreadOnly === 'true',
    }));
  } catch (e) { fail(res, e); }
});

// PATCH /api/registrar/notifications/:id/read
router.patch('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    const { markRead } = await import('../services/notificationService');
    ok(res, await markRead(pid(req), req.user!.userId));
  } catch (e) { fail(res, e); }
});

// POST  /api/registrar/notifications/read-all
router.post('/notifications/read-all', async (req: AuthRequest, res) => {
  try {
    const { markAllRead } = await import('../services/notificationService');
    ok(res, await markAllRead(req.user!.userId));
  } catch (e) { fail(res, e); }
});

export { router as registrarRouter };
export default router;


/**
 * DELETE /api/registrar/semesters/:id
 * Delete a semester/term (hard delete from database)
 */
router.delete('/semesters/:id', requireRole(['REGISTRAR']), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;

    // Check if semester exists
    const semester = await prisma.semester.findUnique({
      where: { id },
    });

    if (!semester) {
      res.status(404).json({ error: 'Semester not found' });
      return;
    }

    const offeringCount = await prisma.courseOffering.count({
      where: { semesterId: id },
    });

    if (offeringCount > 0) {
      res.status(400).json({ 
        error: `Cannot delete semester with ${offeringCount} course offering(s). Delete or reassign courses first.` 
      });
      return;
    }

    // Hard delete the semester
    await prisma.semester.delete({
      where: { id },
    });

    // Create audit log
    await prisma.registrarAuditLog.create({
      data: {
        userId: req.user!.userId,
        action: 'CALENDAR_EVENT_DELETED',
        entityType: 'Semester',
        entityId: id,
        description: `Deleted ${semester.programType} period: ${semester.name}`,
      },
    });

    res.json({ 
      success: true, 
      message: `${semester.name} (${semester.programType}) deleted successfully` 
    });
  } catch (error) {
    console.error('Error deleting semester:', error);
    res.status(500).json({ error: 'Failed to delete semester' });
  }
});
