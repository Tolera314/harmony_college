/**
 * Harmony College — Department Head Service
 * ──────────────────────────────────────────
 * ALL department-scoped authorization is derived from the authenticated
 * user's DepartmentHeadRecord.departmentId.  Client-supplied IDs are
 * NEVER trusted for authorization decisions.
 */

import { prisma }              from '../../lib/prisma';
import { resolveDepartmentFamilyIds } from '../../lib/departmentHierarchy';
import { createNotification } from '../notificationService';
import {
  Role,
  OfferingStatus,
  LeaveStatus,
  DepartmentHeadAction,
  StudentStatus,
  EnrollmentStatus,
  CourseStatus,
  ProgramType,
} from '@prisma/client';

// ─────────────────────────────────────────────────────────────────────────────
// SHARED HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Resolve the HoD record or throw 403 */
export async function resolveHoD(userId: string) {
  const record = await prisma.departmentHeadRecord.findUnique({
    where:  { userId },
    select: { id: true, departmentId: true, isActive: true, title: true, employeeId: true },
  });
  if (!record || !record.isActive) {
    throw new Error('Not authorized: no active Department Head record found for this account.');
  }
  return record;
}

/**
 * Returns the HOD's departmentId (parent/TVET) PLUS any child (SP) department IDs.
 * All scoped queries should use `departmentId: { in: deptIds }` to cover both branches.
 */
export async function resolveDeptIds(hodRecord: { departmentId: string }): Promise<string[]> {
  const children = await prisma.department.findMany({
    where:  { parentId: hodRecord.departmentId, isActive: true },
    select: { id: true },
  });
  return [hodRecord.departmentId, ...children.map(c => c.id)];
}

/** Ensure a CourseOffering belongs to the HoD's department (parent or any child branch) */
async function verifyOfferingDept(offeringId: string, deptIds: string[]) {
  const offering = await prisma.courseOffering.findUnique({
    where:  { id: offeringId },
    select: { id: true, status: true, course: { select: { departmentId: true } } },
  });
  if (!offering) throw new Error('Course offering not found.');
  if (!deptIds.includes(offering.course.departmentId)) {
    throw new Error('Not authorized: this offering does not belong to your department.');
  }
  return offering;
}

/** Ensure a LeaveRequest belongs to faculty in the HoD's department (parent or child) */
async function verifyLeaveDept(leaveId: string, deptIds: string[]) {
  const req = await prisma.departmentLeaveRequest.findUnique({
    where:  { id: leaveId },
    select: { id: true, status: true, instructor: { select: { departmentId: true } } },
  });
  if (!req) throw new Error('Leave request not found.');
  if (!deptIds.includes(req.instructor.departmentId)) {
    throw new Error('Not authorized: this leave request does not belong to your department.');
  }
  return req;
}

// ─────────────────────────────────────────────────────────────────────────────
// PROFILE
// ─────────────────────────────────────────────────────────────────────────────

export async function getProfile(userId: string) {
  const record = await resolveHoD(userId);

  const user = await prisma.user.findUnique({
    where:  { id: userId },
    select: {
      id: true, fullName: true, email: true, phone: true,
      profileCompleted: true, createdAt: true,
      departmentHeadRecord: {
        select: {
          id: true, employeeId: true, title: true, isActive: true, createdAt: true,
          department: { select: { id: true, name: true, code: true, description: true } },
        },
      },
    },
  });
  if (!user) throw new Error('User not found.');
  return user;
}

export async function updateProfile(
  userId: string,
  data: { title?: string },
) {
  const record = await resolveHoD(userId);
  const updated = await prisma.departmentHeadRecord.update({
    where: { id: record.id },
    data:  { ...(data.title ? { title: data.title } : {}) },
    select: { id: true, title: true, employeeId: true },
  });

  await prisma.departmentHeadAuditLog.create({
    data: {
      userId,
      action:      DepartmentHeadAction.PROFILE_UPDATED,
      entityType:  'DepartmentHeadRecord',
      entityId:    record.id,
      description: 'Department Head profile updated.',
    },
  });
  return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD KPIs
// ─────────────────────────────────────────────────────────────────────────────

export async function getDashboard(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptId  = hod.departmentId;
  const deptIds = await resolveDeptIds(hod);

  // ── Program type filter: if specified, filter across all queries ──
  const progTypeFilter = programType ? { programType } : {};

  const [
    activeFaculty,
    activeStudents,
    activeOfferings,
    pendingOfferings,
    pendingLeaves,
    totalCourses,
    totalPrograms,
    totalClasses,
    recentNotifications,
    unreadCount,
    currentSemesterObj,
    deptRecord,
  ] = await Promise.all([
    // Active faculty across parent + child departments
    prisma.instructorRecord.count({
      where: { departmentId: { in: deptIds }, isActive: true },
    }),
    // Active students across parent + child departments (filtered by programType)
    prisma.studentRecord.count({
      where: { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, ...progTypeFilter },
    }),
    // Active course offerings (current semester, filtered by programType)
    prisma.courseOffering.count({
      where: {
        course: { departmentId: { in: deptIds } },
        status: { in: [OfferingStatus.ACTIVE, OfferingStatus.SCHEDULED, OfferingStatus.INSTRUCTOR_ASSIGNED] },
        semester: { isCurrent: true },
        ...progTypeFilter,
      },
    }),
    // Pending approval offerings (filtered by programType)
    prisma.courseOffering.count({
      where: {
        course: { departmentId: { in: deptIds } },
        status: OfferingStatus.DRAFT,
        semester: { isCurrent: true },
        ...progTypeFilter,
      },
    }),
    // Pending leave requests
    prisma.departmentLeaveRequest.count({
      where: {
        instructor: { departmentId: { in: deptIds } },
        status: LeaveStatus.PENDING_DH,
      },
    }),
    // Total courses (filtered by programType)
    prisma.course.count({
      where: { departmentId: { in: deptIds }, ...progTypeFilter },
    }),
    // Active programs - count based on department programType (programs belong to departments)
    prisma.program.count({
      where: {
        departmentId: { in: deptIds },
        isActive: true,
        department: programType ? { programType } : undefined,
      },
    }),
    // Total classes / sections (filtered by programType)
    prisma.courseOffering.count({
      where: { course: { departmentId: { in: deptIds } }, ...progTypeFilter },
    }),
    // Recent notifications for this user (last 10)
    prisma.notification.findMany({
      where:   { userId },
      orderBy: { createdAt: 'desc' },
      take:    10,
      select:  { id: true, title: true, message: true, type: true, isRead: true, createdAt: true },
    }),
    // Unread notification count
    prisma.notification.count({ where: { userId, isRead: false } }),
    // Current semester info
    prisma.semester.findFirst({
      where: { isCurrent: true },
      select: { name: true, academicYear: { select: { name: true } } },
    }),
    // Department details (show the parent/canonical dept record)
    prisma.department.findUnique({
      where:  { id: deptId },
      select: { id: true, name: true, code: true, programType: true },
    }),
  ]);

  // Department avg GPA across all branches (filtered by programType)
  const gpaAgg = await prisma.studentRecord.aggregate({
    where:   { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, ...progTypeFilter },
    _avg:    { gpa: true },
    _count:  { id: true },
  });

  // Dept attendance average across all branches (filtered by programType if specified)
  const attendanceData = programType
    ? await prisma.$queryRaw<{ rate: number }[]>`
        SELECT
          ROUND(
            100.0 * SUM(CASE WHEN ar.status = 'PRESENT' OR ar.status = 'LATE' THEN 1 ELSE 0 END)
            / NULLIF(COUNT(ar.id), 0),
            1
          ) AS rate
        FROM "AttendanceRecord" ar
        INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
        INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
        INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
        INNER JOIN "Course" c ON c.id = co."courseId"
        INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
        WHERE sr."departmentId" = ANY(${deptIds})
          AND sr."programType" = ${programType}::"ProgramType"
      `
    : await prisma.$queryRaw<{ rate: number }[]>`
        SELECT
          ROUND(
            100.0 * SUM(CASE WHEN ar.status = 'PRESENT' OR ar.status = 'LATE' THEN 1 ELSE 0 END)
            / NULLIF(COUNT(ar.id), 0),
            1
          ) AS rate
        FROM "AttendanceRecord" ar
        INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
        INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
        INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
        INNER JOIN "Course" c ON c.id = co."courseId"
        INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
        WHERE sr."departmentId" = ANY(${deptIds})
      `;
  const attendanceRate = attendanceData[0]?.rate ?? 0;

  // Capacity utilization across all branches
  const capacityData = await prisma.courseOffering.aggregate({
    where: {
      course:   { departmentId: { in: deptIds } },
      semester: { isCurrent: true },
      status:   { in: [OfferingStatus.ACTIVE, OfferingStatus.SCHEDULED, OfferingStatus.INSTRUCTOR_ASSIGNED] },
    },
    _sum: { capacity: true },
  });
  const enrolledData = await prisma.enrollment.count({
    where: {
      status:         EnrollmentStatus.ACTIVE,
      courseOffering: {
        course:   { departmentId: { in: deptIds } },
        semester: { isCurrent: true },
        status:   { in: [OfferingStatus.ACTIVE, OfferingStatus.SCHEDULED, OfferingStatus.INSTRUCTOR_ASSIGNED] },
      },
    },
  });
  const totalCapacity = capacityData._sum.capacity ?? 0;
  const capacityUtilization = totalCapacity > 0
    ? Math.round((enrolledData / totalCapacity) * 100)
    : 0;

  // Enrollment trend (last 5 semesters) across all branches
  const enrollmentTrend = await prisma.$queryRaw<{ sem: string; count: bigint }[]>`
    SELECT
      s.name || ' ' || ay.name AS sem,
      COUNT(e.id) AS count
    FROM "Enrollment" e
    INNER JOIN "CourseOffering" co ON co.id = e."courseOfferingId"
    INNER JOIN "Course" c ON c.id = co."courseId"
    INNER JOIN "Semester" s ON s.id = co."semesterId"
    INNER JOIN "AcademicYear" ay ON ay.id = s."academicYearId"
    WHERE c."departmentId" = ANY(${deptIds})
      AND e.status != 'DROPPED'
    GROUP BY s.name, ay.name, s."startDate"
    ORDER BY s."startDate" DESC
    LIMIT 5
  `;

  return {
    department: deptRecord || { id: deptId, name: 'Department', code: 'DEP' },
    currentSemester: currentSemesterObj
      ? `${currentSemesterObj.name} (${currentSemesterObj.academicYear.name})`
      : 'Active Semester',
    kpis: {
      activeFaculty,
      activeStudents,
      activeOfferings,
      pendingOfferings,
      pendingLeaves,
      totalCourses,
      totalPrograms,
      totalClasses,
      avgGpa:            +(gpaAgg._avg.gpa ?? 0).toFixed(2),
      attendanceRate:    +Number(attendanceRate).toFixed(1),
      capacityUtilization,
    },
    enrollmentTrend: enrollmentTrend.map(r => ({
      semester: r.sem,
      count:    Number(r.count),
    })).reverse(),
    notifications:       recentNotifications,
    unreadNotifications: unreadCount,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// COURSE OFFERINGS
// ─────────────────────────────────────────────────────────────────────────────

export async function getCourseOfferings(
  userId: string,
  params: {
    page?: number; limit?: number; search?: string;
    status?: string; semesterId?: string; programType?: 'TVET' | 'SHORT_PROGRAM';
  },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const page  = params.page  ?? 1;
  const limit = params.limit ?? 20;
  const skip  = (page - 1) * limit;

  const where: any = {
    course: { departmentId: { in: deptIds } },
  };

  if (params.status && params.status !== 'ALL') {
    where.status = params.status;
  }
  if (params.semesterId) {
    where.semesterId = params.semesterId;
  } else {
    // Default to current semester if not specified
    const currentSemester = await prisma.semester.findFirst({
      where: { isCurrent: true },
      select: { id: true },
    });
    if (currentSemester) where.semesterId = currentSemester.id;
  }
  if (params.programType) {
    where.course.programType = params.programType;
  }
  if (params.search) {
    where.OR = [
      { course: { code:    { contains: params.search, mode: 'insensitive' } } },
      { course: { name:    { contains: params.search, mode: 'insensitive' } } },
    ];
  }

  const [total, offerings, pendingCount] = await Promise.all([
    prisma.courseOffering.count({ where }),
    prisma.courseOffering.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ status: 'asc' }, { course: { code: 'asc' } }],
      select: {
        id: true, status: true, capacity: true, section: true,
        createdAt: true, updatedAt: true,
        course: {
          select: {
            id: true, code: true, name: true, creditHours: true,
            prerequisites: {
              select: { prerequisite: { select: { code: true, name: true } } },
            },
          },
        },
        semester: {
          select: {
            id: true, name: true, isCurrent: true,
            academicYear: { select: { name: true } },
          },
        },
        instructor: {
          select: {
            id: true, title: true, employeeId: true,
            user: { select: { fullName: true, email: true } },
          },
        },
        room: { select: { id: true, name: true, building: true, capacity: true } },
        timetables: {
          select: { dayOfWeek: true, startTime: true, endTime: true },
          orderBy: { dayOfWeek: 'asc' },
        },
        _count: { select: { enrollments: true } },
      },
    }),
    prisma.courseOffering.count({
      where: {
        course: { departmentId: { in: deptIds } },
        status: OfferingStatus.DRAFT,
        ...(where.semesterId ? { semesterId: where.semesterId } : {}),
      },
    }),
  ]);

  return {
    total,
    pendingCount,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    offerings:  offerings.map(o => ({
      ...o,
      enrolledCount:       o._count.enrollments,
      utilizationPct:      o.capacity > 0 ? Math.round((o._count.enrollments / o.capacity) * 100) : 0,
    })),
  };
}

export async function getCourseOfferingDetail(userId: string, offeringId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  await verifyOfferingDept(offeringId, deptIds);

  const offering = await prisma.courseOffering.findUnique({
    where:  { id: offeringId },
    select: {
      id: true, status: true, capacity: true, section: true,
      createdAt: true, updatedAt: true,
      course: {
        select: {
          id: true, code: true, name: true, creditHours: true, description: true, status: true,
          prerequisites: {
            select: { prerequisite: { select: { id: true, code: true, name: true } } },
          },
        },
      },
      semester: {
        select: {
          id: true, name: true, isCurrent: true, startDate: true, endDate: true,
          academicYear: { select: { name: true } },
        },
      },
      instructor: {
        select: {
          id: true, title: true, employeeId: true, specialization: true, isActive: true,
          user: { select: { fullName: true, email: true, phone: true } },
        },
      },
      room: { select: { id: true, name: true, building: true, capacity: true } },
      timetables: {
        select: { dayOfWeek: true, startTime: true, endTime: true },
        orderBy: { dayOfWeek: 'asc' },
      },
      enrollments: {
        where:  { status: EnrollmentStatus.ACTIVE },
        take:   10,
        select: {
          id: true, status: true, enrolledAt: true,
          studentRecord: {
            select: {
              id: true, studentId: true, gpa: true, yearLevel: true,
              user: { select: { fullName: true } },
            },
          },
        },
      },
      _count: { select: { enrollments: true } },
    },
  });
  if (!offering) throw new Error('Course offering not found.');

  return {
    ...offering,
    enrolledCount:   offering._count.enrollments,
    utilizationPct:  offering.capacity > 0
      ? Math.round((offering._count.enrollments / offering.capacity) * 100)
      : 0,
  };
}

export async function approveOffering(
  userId: string,
  offeringId: string,
  ipAddress?: string,
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const existing = await verifyOfferingDept(offeringId, deptIds);

  if (existing.status !== OfferingStatus.DRAFT) {
    throw new Error(`Cannot approve: offering is currently "${existing.status}", not DRAFT.`);
  }

  const fullOffering = await prisma.courseOffering.findUnique({
    where: { id: offeringId },
    select: { roomId: true, timetables: { select: { id: true } } },
  });

  const nextStatus = (fullOffering?.roomId && (fullOffering?.timetables.length ?? 0) > 0)
    ? OfferingStatus.SCHEDULED
    : OfferingStatus.INSTRUCTOR_ASSIGNED;

  const [updated] = await prisma.$transaction([
    prisma.courseOffering.update({
      where: { id: offeringId },
      data:  { status: nextStatus },
      select: { id: true, status: true },
    }),
    prisma.departmentHeadAuditLog.create({
      data: {
        userId,
        action:      DepartmentHeadAction.OFFERING_APPROVED,
        entityType:  'CourseOffering',
        entityId:    offeringId,
        description: `Course offering approved by Department Head. Status updated to ${nextStatus}.`,
        metadata:    { previousStatus: existing.status, newStatus: nextStatus },
        ipAddress:   ipAddress ?? null,
      },
    }),
  ]);

  // Notify the DH actor — socket push so it lands immediately in their notification panel
  createNotification({
    userId,
    title:     'Course Offering Approved',
    message:   `You approved a course offering (ID: ${offeringId}).`,
    type:      'SUCCESS',
    actionTab: 'approvals',
  }).catch(() => {});
  return updated;
}

export async function rejectOffering(
  userId: string,
  offeringId: string,
  reason: string,
  ipAddress?: string,
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const existing = await verifyOfferingDept(offeringId, deptIds);

  if (existing.status !== OfferingStatus.DRAFT) {
    throw new Error(`Cannot reject: offering is currently "${existing.status}", not DRAFT.`);
  }

  const [updated] = await prisma.$transaction([
    prisma.courseOffering.update({
      where: { id: offeringId },
      data:  { status: OfferingStatus.CANCELLED },
      select: { id: true, status: true },
    }),
    prisma.departmentHeadAuditLog.create({
      data: {
        userId,
        action:      DepartmentHeadAction.OFFERING_REJECTED,
        entityType:  'CourseOffering',
        entityId:    offeringId,
        description: `Course offering rejected by Department Head. Reason: ${reason}`,
        metadata:    { previousStatus: existing.status, newStatus: OfferingStatus.CANCELLED, reason },
        ipAddress:   ipAddress ?? null,
      },
    }),
  ]);

  return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// FACULTY
// ─────────────────────────────────────────────────────────────────────────────

export async function getFaculty(
  userId: string,
  params: { page?: number; limit?: number; search?: string; isActive?: boolean; programType?: 'TVET' | 'SHORT_PROGRAM' },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const page  = params.page  ?? 1;
  const limit = params.limit ?? 20;
  const skip  = (page - 1) * limit;

  const where: any = { departmentId: { in: deptIds } };
  if (params.isActive !== undefined) where.isActive = params.isActive;
  if (params.programType) {
    where.OR = [
      { department: { programType: params.programType } },
      { offerings: { some: { programType: params.programType } } },
    ];
  }
  if (params.search) {
    const searchFilter = [
      { user: { fullName: { contains: params.search, mode: 'insensitive' } } },
      { specialization: { contains: params.search, mode: 'insensitive' } },
      { employeeId:     { contains: params.search, mode: 'insensitive' } },
    ];
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { OR: searchFilter }];
      delete where.OR;
    } else {
      where.OR = searchFilter;
    }
  }

  const [total, faculty] = await Promise.all([
    prisma.instructorRecord.count({ where }),
    prisma.instructorRecord.findMany({
      where,
      skip,
      take: limit,
      orderBy: { user: { fullName: 'asc' } },
      select: {
        id: true, employeeId: true, title: true, specialization: true, isActive: true, createdAt: true,
        user: { select: { id: true, fullName: true, email: true, phone: true } },
        _count: {
          select: {
            offerings: {
              where: {
                semester: { isCurrent: true },
                ...(params.programType ? { programType: params.programType } : {}),
              },
            },
          },
        },
      },
    }),
  ]);

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    faculty:    faculty.map(f => ({
      id:             f.id,
      employeeId:     f.employeeId,
      title:          f.title,
      specialization: f.specialization,
      isActive:       f.isActive,
      joinedAt:       f.createdAt,
      fullName:       f.user.fullName,
      email:          f.user.email,
      phone:          f.user.phone,
      currentOfferings: f._count.offerings,
    })),
  };
}

export async function getFacultyDetail(userId: string, instructorId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const instructor = await prisma.instructorRecord.findUnique({
    where:  { id: instructorId },
    select: {
      id: true, employeeId: true, title: true, specialization: true, isActive: true,
      departmentId: true, createdAt: true,
      user: { select: { fullName: true, email: true, phone: true } },
      offerings: {
        where: {
          semester: { isCurrent: true },
          ...(programType ? { programType } : {}),
        },
        select: {
          id: true, status: true, capacity: true, section: true,
          course: { select: { code: true, name: true, creditHours: true } },
          timetables: {
            select: { dayOfWeek: true, startTime: true, endTime: true },
            orderBy: { dayOfWeek: 'asc' },
          },
          _count: { select: { enrollments: true } },
        },
      },
      leaveRequests: {
        orderBy: { createdAt: 'desc' },
        take:    5,
        select: {
          id: true, leaveType: true, status: true, startDate: true,
          endDate: true, durationDays: true, createdAt: true,
        },
      },
    },
  });
  if (!instructor) throw new Error('Instructor not found.');
  if (!deptIds.includes(instructor.departmentId)) {
    throw new Error('Not authorized: this instructor does not belong to your department.');
  }

  return instructor;
}

// ─────────────────────────────────────────────────────────────────────────────
// STUDENTS
// ─────────────────────────────────────────────────────────────────────────────

export async function getStudents(
  userId: string,
  params: {
    page?: number; limit?: number; search?: string;
    yearLevel?: number; status?: string; standing?: string;
    programType?: 'TVET' | 'SHORT_PROGRAM';
    shortProgramDuration?: string; // Add Short Program duration filter
  },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const page  = params.page  ?? 1;
  const limit = params.limit ?? 20;
  const skip  = (page - 1) * limit;

  const where: any = { departmentId: { in: deptIds } };
  if (params.status && params.status !== 'ALL') where.status = params.status;
  
  // Filter by yearLevel for TVET or shortProgramDuration for SHORT_PROGRAM
  if (params.programType === 'SHORT_PROGRAM' && params.shortProgramDuration) {
    where.shortProgramDuration = params.shortProgramDuration;
  } else if (params.yearLevel) {
    where.yearLevel = params.yearLevel;
  }
  
  // Filter by programType if specified to separate TVET and SHORT_PROGRAM contexts
  if (params.programType) {
    where.programType = params.programType;
  }
  
  if (params.search) {
    where.OR = [
      { user:    { fullName: { contains: params.search, mode: 'insensitive' } } },
      { studentId: { contains: params.search, mode: 'insensitive' } },
      { program:   { name: { contains: params.search, mode: 'insensitive' } } },
    ];
  }

  const [total, students] = await Promise.all([
    prisma.studentRecord.count({ where }),
    prisma.studentRecord.findMany({
      where,
      skip,
      take: limit,
      orderBy: { user: { fullName: 'asc' } },
      select: {
        id: true, studentId: true, yearLevel: true, gpa: true,
        totalCredits: true, status: true, admittedAt: true,
        programType: true, shortProgramDuration: true,
        user:    { select: { fullName: true, email: true } },
        program: { select: { id: true, name: true, code: true, totalCredits: true } },
        _count:  { select: { enrollments: true } },
      },
    }),
  ]);

  // Compute attendance rates per student in one query
  const studentIds = students.map(s => s.id);
  const attRates = studentIds.length > 0
    ? await prisma.$queryRaw<{ sr_id: string; rate: number }[]>`
        SELECT
          ar."studentRecordId" AS sr_id,
          ROUND(
            100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END)
            / NULLIF(COUNT(ar.id), 0),
            1
          ) AS rate
        FROM "AttendanceRecord" ar
        WHERE ar."studentRecordId" = ANY(${studentIds})
        GROUP BY ar."studentRecordId"
      `
    : [];

  const attMap = new Map(attRates.map(r => [r.sr_id, +Number(r.rate).toFixed(1)]));

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    students:   students.map(s => ({
      id:              s.id,
      studentId:       s.studentId,
      fullName:        s.user.fullName,
      email:           s.user.email,
      program:         s.program,
      yearLevel:       s.yearLevel,
      programType:     s.programType,
      shortProgramDuration: s.shortProgramDuration,
      gpa:             s.gpa,
      totalCredits:    s.totalCredits,
      status:          s.status,
      admittedAt:      s.admittedAt,
      attendanceRate:  attMap.get(s.id) ?? null,
      activeEnrollments: s._count.enrollments,
    })),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// NEW ADMISSIONS — students admitted to the HoD's dept in the last N days
// ─────────────────────────────────────────────────────────────────────────────

export async function getNewAdmissions(userId: string, days = 60, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const since = new Date();
  since.setDate(since.getDate() - days);

  const records = await prisma.studentRecord.findMany({
    where: {
      departmentId: { in: deptIds },
      status:       StudentStatus.ACTIVE,
      admittedAt:   { gte: since },
      ...(programType ? { programType } : {}),
    },
    orderBy: { admittedAt: 'desc' },
    take: 20,
    select: {
      id:         true,
      studentId:  true,
      admittedAt: true,
      programType: true,
      user:       { select: { fullName: true, email: true } },
      program:    { select: { id: true, name: true, code: true } },
      department: { select: { id: true, name: true, code: true } },
    },
  });

  return {
    total: records.length,
    days,
    admissions: records.map(r => ({
      id:          r.id,
      studentId:   r.studentId,
      fullName:    r.user.fullName,
      email:       r.user.email,
      program:     r.program,
      department:  r.department,
      programType: r.programType,
      admittedAt:  r.admittedAt,
    })),
  };
}

export async function getStudentDetail(userId: string, studentRecordId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const student = await prisma.studentRecord.findUnique({
    where:  { id: studentRecordId },
    select: {
      id: true, studentId: true, yearLevel: true, gpa: true,
      totalCredits: true, status: true, admittedAt: true,
      departmentId: true, programType: true, shortProgramDuration: true,
      user:    { select: { fullName: true, email: true, phone: true } },
      program: { select: { id: true, name: true, code: true, totalCredits: true } },
      enrollments: {
        where:   { status: { in: [EnrollmentStatus.ACTIVE, EnrollmentStatus.COMPLETED] } },
        orderBy: { enrolledAt: 'desc' },
        take:    20,
        select:  {
          id: true, status: true, enrolledAt: true,
          courseOffering: {
            select: {
              id: true, section: true, status: true,
              course:   { select: { code: true, name: true, creditHours: true } },
              semester: { select: { name: true, academicYear: { select: { name: true } } } },
            },
          },
          grade: { select: { letterGrade: true, gradePoints: true, creditHours: true, gradedAt: true } },
        },
      },
    },
  });
  if (!student) throw new Error('Student not found.');
  if (!deptIds.includes(student.departmentId)) {
    throw new Error('Not authorized: this student does not belong to your department.');
  }

  // Calculate GPA from grades
  let calculatedGpa = 0;
  let totalQualityPoints = 0;
  let totalCreditHours = 0;

  for (const enrollment of student.enrollments) {
    if (enrollment.grade?.gradePoints !== null && enrollment.grade?.gradePoints !== undefined && enrollment.grade?.creditHours) {
      const gradePoints = Number(enrollment.grade.gradePoints);
      const creditHours = Number(enrollment.grade.creditHours);
      
      totalQualityPoints += gradePoints * creditHours;
      totalCreditHours += creditHours;
    }
  }

  if (totalCreditHours > 0) {
    calculatedGpa = totalQualityPoints / totalCreditHours;
  }

  // Attendance summary
  const attendanceSummary = await prisma.$queryRaw<{
    total: bigint; present: bigint; absent: bigint; late: bigint; excused: bigint;
  }[]>`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN ar.status = 'PRESENT' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN ar.status = 'ABSENT'  THEN 1 ELSE 0 END) AS absent,
      SUM(CASE WHEN ar.status = 'LATE'    THEN 1 ELSE 0 END) AS late,
      SUM(CASE WHEN ar.status = 'EXCUSED' THEN 1 ELSE 0 END) AS excused
    FROM "AttendanceRecord" ar
    WHERE ar."studentRecordId" = ${studentRecordId}
  `;
  const att = attendanceSummary[0];
  const total   = Number(att?.total   ?? 0);
  const present = Number(att?.present ?? 0);
  const late    = Number(att?.late    ?? 0);

  return {
    ...student,
    gpa: calculatedGpa, // Use calculated GPA instead of stored value
    attendance: {
      total,
      present:         Number(att?.present ?? 0),
      absent:          Number(att?.absent  ?? 0),
      late,
      excused:         Number(att?.excused ?? 0),
      rate:            total > 0 ? +((present + late) / total * 100).toFixed(1) : null,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// REPORTS
// ─────────────────────────────────────────────────────────────────────────────

export async function getEnrollmentReport(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const [byCourse, byProgram, trend] = await Promise.all([
    programType
      ? prisma.$queryRaw<{ code: string; name: string; enrolled: bigint; capacity: bigint; pct: number }[]>`
          SELECT c.code, c.name, COUNT(e.id) AS enrolled, SUM(co.capacity) AS capacity,
            ROUND(100.0 * COUNT(e.id) / NULLIF(SUM(co.capacity), 0), 1) AS pct
          FROM "CourseOffering" co
          INNER JOIN "Course" c    ON c.id = co."courseId"
          INNER JOIN "Semester" s  ON s.id = co."semesterId" AND s."isCurrent" = true
          LEFT  JOIN "Enrollment" e ON e."courseOfferingId" = co.id AND e.status != 'DROPPED'
          WHERE c."departmentId" = ANY(${deptIds}) AND co."programType" = ${programType}::"ProgramType"
          GROUP BY c.code, c.name ORDER BY enrolled DESC
        `
      : prisma.$queryRaw<{ code: string; name: string; enrolled: bigint; capacity: bigint; pct: number }[]>`
          SELECT c.code, c.name, COUNT(e.id) AS enrolled, SUM(co.capacity) AS capacity,
            ROUND(100.0 * COUNT(e.id) / NULLIF(SUM(co.capacity), 0), 1) AS pct
          FROM "CourseOffering" co
          INNER JOIN "Course" c    ON c.id = co."courseId"
          INNER JOIN "Semester" s  ON s.id = co."semesterId" AND s."isCurrent" = true
          LEFT  JOIN "Enrollment" e ON e."courseOfferingId" = co.id AND e.status != 'DROPPED'
          WHERE c."departmentId" = ANY(${deptIds})
          GROUP BY c.code, c.name ORDER BY enrolled DESC
        `,
    programType
      ? prisma.$queryRaw<{ prog: string; count: bigint }[]>`
          SELECT p.name AS prog, COUNT(sr.id) AS count
          FROM "StudentRecord" sr INNER JOIN "Program" p ON p.id = sr."programId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND sr.status = 'ACTIVE' AND sr."programType" = ${programType}::"ProgramType"
          GROUP BY p.name ORDER BY count DESC
        `
      : prisma.$queryRaw<{ prog: string; count: bigint }[]>`
          SELECT p.name AS prog, COUNT(sr.id) AS count
          FROM "StudentRecord" sr INNER JOIN "Program" p ON p.id = sr."programId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND sr.status = 'ACTIVE'
          GROUP BY p.name ORDER BY count DESC
        `,
    programType
      ? prisma.$queryRaw<{ sem: string; count: bigint }[]>`
          SELECT s.name || ' ' || ay.name AS sem, COUNT(e.id) AS count
          FROM "Enrollment" e
          INNER JOIN "CourseOffering" co ON co.id = e."courseOfferingId"
          INNER JOIN "Course" c ON c.id = co."courseId"
          INNER JOIN "Semester" s ON s.id = co."semesterId"
          INNER JOIN "AcademicYear" ay ON ay.id = s."academicYearId"
          WHERE c."departmentId" = ANY(${deptIds}) AND e.status != 'DROPPED' AND co."programType" = ${programType}::"ProgramType"
          GROUP BY s.name, ay.name, s."startDate" ORDER BY s."startDate" DESC LIMIT 6
        `
      : prisma.$queryRaw<{ sem: string; count: bigint }[]>`
          SELECT s.name || ' ' || ay.name AS sem, COUNT(e.id) AS count
          FROM "Enrollment" e
          INNER JOIN "CourseOffering" co ON co.id = e."courseOfferingId"
          INNER JOIN "Course" c ON c.id = co."courseId"
          INNER JOIN "Semester" s ON s.id = co."semesterId"
          INNER JOIN "AcademicYear" ay ON ay.id = s."academicYearId"
          WHERE c."departmentId" = ANY(${deptIds}) AND e.status != 'DROPPED'
          GROUP BY s.name, ay.name, s."startDate" ORDER BY s."startDate" DESC LIMIT 6
        `,
  ]);

  return {
    byCourse:  byCourse.map(r => ({ ...r, enrolled: Number(r.enrolled), capacity: Number(r.capacity) })),
    byProgram: byProgram.map(r => ({ program: r.prog, count: Number(r.count) })),
    trend:     trend.map(r => ({ semester: r.sem, count: Number(r.count) })).reverse(),
  };
}

export async function getAttendanceReport(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const [byCourse, lowStudents, weeklyTrend] = await Promise.all([
    programType
      ? prisma.$queryRaw<{ code: string; name: string; total: bigint; present: bigint; rate: number }[]>`
          SELECT c.code, c.name, COUNT(ar.id) AS total,
            SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) AS present,
            ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) AS rate
          FROM "AttendanceRecord" ar
          INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
          INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
          INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
          INNER JOIN "Course" c ON c.id = co."courseId"
          INNER JOIN "Semester" s ON s.id = co."semesterId" AND s."isCurrent" = true
          WHERE c."departmentId" = ANY(${deptIds}) AND co."programType" = ${programType}::"ProgramType"
          GROUP BY c.code, c.name ORDER BY rate ASC
        `
      : prisma.$queryRaw<{ code: string; name: string; total: bigint; present: bigint; rate: number }[]>`
          SELECT c.code, c.name, COUNT(ar.id) AS total,
            SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) AS present,
            ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) AS rate
          FROM "AttendanceRecord" ar
          INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
          INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
          INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
          INNER JOIN "Course" c ON c.id = co."courseId"
          INNER JOIN "Semester" s ON s.id = co."semesterId" AND s."isCurrent" = true
          WHERE c."departmentId" = ANY(${deptIds})
          GROUP BY c.code, c.name ORDER BY rate ASC
        `,
    programType
      ? prisma.$queryRaw<{ sr_id: string; name: string; student_id: string; rate: number }[]>`
          SELECT sr.id AS sr_id, u."fullName" AS name, sr."studentId" AS student_id,
            ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) AS rate
          FROM "AttendanceRecord" ar
          INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
          INNER JOIN "User" u ON u.id = sr."userId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND sr."programType" = ${programType}::"ProgramType"
          GROUP BY sr.id, u."fullName", sr."studentId"
          HAVING ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) < 80
          ORDER BY rate ASC LIMIT 20
        `
      : prisma.$queryRaw<{ sr_id: string; name: string; student_id: string; rate: number }[]>`
          SELECT sr.id AS sr_id, u."fullName" AS name, sr."studentId" AS student_id,
            ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) AS rate
          FROM "AttendanceRecord" ar
          INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
          INNER JOIN "User" u ON u.id = sr."userId"
          WHERE sr."departmentId" = ANY(${deptIds})
          GROUP BY sr.id, u."fullName", sr."studentId"
          HAVING ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) < 80
          ORDER BY rate ASC LIMIT 20
        `,
    programType
      ? prisma.$queryRaw<{ week: string; rate: number }[]>`
          SELECT TO_CHAR(DATE_TRUNC('week', cs.date), 'Mon DD') AS week,
            ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) AS rate
          FROM "AttendanceRecord" ar
          INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
          INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
          INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
          INNER JOIN "Course" c ON c.id = co."courseId"
          INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND sr."programType" = ${programType}::"ProgramType" AND cs.date >= NOW() - INTERVAL '8 weeks'
          GROUP BY DATE_TRUNC('week', cs.date) ORDER BY DATE_TRUNC('week', cs.date) ASC
        `
      : prisma.$queryRaw<{ week: string; rate: number }[]>`
          SELECT TO_CHAR(DATE_TRUNC('week', cs.date), 'Mon DD') AS week,
            ROUND(100.0 * SUM(CASE WHEN ar.status IN ('PRESENT','LATE') THEN 1 ELSE 0 END) / NULLIF(COUNT(ar.id), 0), 1) AS rate
          FROM "AttendanceRecord" ar
          INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
          INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
          INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
          INNER JOIN "Course" c ON c.id = co."courseId"
          INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND cs.date >= NOW() - INTERVAL '8 weeks'
          GROUP BY DATE_TRUNC('week', cs.date) ORDER BY DATE_TRUNC('week', cs.date) ASC
        `,
  ]);

  return {
    byCourse:    byCourse.map(r => ({ ...r, total: Number(r.total), present: Number(r.present) })),
    lowStudents: lowStudents.map(r => ({ id: r.sr_id, name: r.name, studentId: r.student_id, rate: +Number(r.rate).toFixed(1) })),
    weeklyTrend: weeklyTrend.map(r => ({ week: r.week, rate: +Number(r.rate).toFixed(1) })),
  };
}

export async function getPerformanceReport(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const progTypeFilter = programType ? { programType } : {};

  const [avgGpa, gpaByProgram, gradeDist, atRisk] = await Promise.all([
    prisma.studentRecord.aggregate({
      where: { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, ...progTypeFilter },
      _avg:  { gpa: true },
    }),
    programType
      ? prisma.$queryRaw<{ prog: string; avg_gpa: number; count: bigint }[]>`
          SELECT p.name AS prog, ROUND(AVG(sr.gpa)::numeric, 2) AS avg_gpa, COUNT(sr.id) AS count
          FROM "StudentRecord" sr INNER JOIN "Program" p ON p.id = sr."programId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND sr.status = 'ACTIVE' AND sr."programType" = ${programType}::"ProgramType"
          GROUP BY p.name ORDER BY avg_gpa DESC
        `
      : prisma.$queryRaw<{ prog: string; avg_gpa: number; count: bigint }[]>`
          SELECT p.name AS prog, ROUND(AVG(sr.gpa)::numeric, 2) AS avg_gpa, COUNT(sr.id) AS count
          FROM "StudentRecord" sr INNER JOIN "Program" p ON p.id = sr."programId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND sr.status = 'ACTIVE'
          GROUP BY p.name ORDER BY avg_gpa DESC
        `,
    programType
      ? prisma.$queryRaw<{ letter: string; count: bigint }[]>`
          SELECT cg."letterGrade" AS letter, COUNT(*) AS count
          FROM "CourseGrade" cg INNER JOIN "StudentRecord" sr ON sr.id = cg."studentRecordId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND cg."letterGrade" IS NOT NULL AND sr."programType" = ${programType}::"ProgramType"
          GROUP BY cg."letterGrade" ORDER BY count DESC
        `
      : prisma.$queryRaw<{ letter: string; count: bigint }[]>`
          SELECT cg."letterGrade" AS letter, COUNT(*) AS count
          FROM "CourseGrade" cg INNER JOIN "StudentRecord" sr ON sr.id = cg."studentRecordId"
          WHERE sr."departmentId" = ANY(${deptIds}) AND cg."letterGrade" IS NOT NULL
          GROUP BY cg."letterGrade" ORDER BY count DESC
        `,
    prisma.studentRecord.count({
      where: { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, gpa: { lt: 2.0 }, ...progTypeFilter },
    }),
  ]);

  return {
    avgGpa:       +(avgGpa._avg.gpa ?? 0).toFixed(2),
    gpaByProgram: gpaByProgram.map(r => ({ program: r.prog, avgGpa: +Number(r.avg_gpa).toFixed(2), count: Number(r.count) })),
    gradeDist:    gradeDist.map(r => ({ grade: r.letter, count: Number(r.count) })),
    atRiskCount:  atRisk,
  };
}

export async function getWorkloadReport(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const workload = programType
    ? await prisma.$queryRaw<{
        instr_id: string; name: string; emp_id: string; offerings: bigint; enrolled: bigint;
      }[]>`
        SELECT ir.id AS instr_id, u."fullName" AS name, ir."employeeId" AS emp_id,
          COUNT(DISTINCT co.id) AS offerings, COUNT(DISTINCT e.id) AS enrolled
        FROM "InstructorRecord" ir INNER JOIN "User" u ON u.id = ir."userId"
        LEFT JOIN "CourseOffering" co ON co."instructorId" = ir.id
          AND co."semesterId" IN (SELECT id FROM "Semester" WHERE "isCurrent" = true)
          AND co."programType" = ${programType}::"ProgramType"
        LEFT JOIN "Enrollment" e ON e."courseOfferingId" = co.id AND e.status = 'ACTIVE'
        WHERE ir."departmentId" = ANY(${deptIds}) AND ir."isActive" = true
        GROUP BY ir.id, u."fullName", ir."employeeId" ORDER BY offerings DESC
      `
    : await prisma.$queryRaw<{
        instr_id: string; name: string; emp_id: string; offerings: bigint; enrolled: bigint;
      }[]>`
        SELECT ir.id AS instr_id, u."fullName" AS name, ir."employeeId" AS emp_id,
          COUNT(DISTINCT co.id) AS offerings, COUNT(DISTINCT e.id) AS enrolled
        FROM "InstructorRecord" ir INNER JOIN "User" u ON u.id = ir."userId"
        LEFT JOIN "CourseOffering" co ON co."instructorId" = ir.id
          AND co."semesterId" IN (SELECT id FROM "Semester" WHERE "isCurrent" = true)
        LEFT JOIN "Enrollment" e ON e."courseOfferingId" = co.id AND e.status = 'ACTIVE'
        WHERE ir."departmentId" = ANY(${deptIds}) AND ir."isActive" = true
        GROUP BY ir.id, u."fullName", ir."employeeId" ORDER BY offerings DESC
      `;

  return workload.map(r => ({
    instructorId: r.instr_id,
    fullName:     r.name,
    employeeId:   r.emp_id,
    offerings:    Number(r.offerings),
    enrolled:     Number(r.enrolled),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// LEAVE REQUESTS
// ─────────────────────────────────────────────────────────────────────────────

export async function getLeaveRequests(
  userId: string,
  params: { page?: number; limit?: number; status?: string; search?: string; programType?: 'TVET' | 'SHORT_PROGRAM' },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const page  = params.page  ?? 1;
  const limit = params.limit ?? 20;
  const skip  = (page - 1) * limit;

  const where: any = { instructor: { departmentId: { in: deptIds } } };
  if (params.status && params.status !== 'ALL') where.status = params.status;
  if (params.programType) {
    where.instructor = {
      ...where.instructor,
      OR: [
        { department: { programType: params.programType } },
        { offerings: { some: { programType: params.programType } } },
      ],
    };
  }
  if (params.search) {
    where.instructor = {
      ...where.instructor,
      user: { fullName: { contains: params.search, mode: 'insensitive' } },
    };
  }

  const [total, requests] = await Promise.all([
    prisma.departmentLeaveRequest.count({ where }),
    prisma.departmentLeaveRequest.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, leaveType: true, startDate: true, endDate: true,
        durationDays: true, reason: true, supportingDocUrl: true,
        status: true, dhComment: true, dhReviewedAt: true,
        hrComment: true, hrReviewedAt: true,
        createdAt: true, updatedAt: true,
        instructor: {
          select: {
            id: true, employeeId: true, title: true, specialization: true,
            user: { select: { fullName: true, email: true } },
          },
        },
      },
    }),
  ]);

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    requests,
  };
}

export async function approveLeave(
  userId: string,
  leaveId: string,
  comment?: string,
  ipAddress?: string,
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const existing = await verifyLeaveDept(leaveId, deptIds);

  if (existing.status !== LeaveStatus.PENDING_DH) {
    throw new Error(`Cannot approve: request is currently "${existing.status}".`);
  }

  const [updated] = await prisma.$transaction([
    prisma.departmentLeaveRequest.update({
      where: { id: leaveId },
      data:  {
        status:         LeaveStatus.DH_APPROVED,
        reviewedByDhId: hod.id,
        dhComment:      comment ?? null,
        dhReviewedAt:   new Date(),
      },
      select: { id: true, status: true },
    }),
    prisma.departmentHeadAuditLog.create({
      data: {
        userId,
        action:      DepartmentHeadAction.LEAVE_APPROVED,
        entityType:  'DepartmentLeaveRequest',
        entityId:    leaveId,
        description: `Faculty leave request approved by Department Head.${comment ? ` Comment: ${comment}` : ''}`,
        metadata:    { previousStatus: existing.status, newStatus: LeaveStatus.DH_APPROVED, comment },
        ipAddress:   ipAddress ?? null,
      },
    }),
  ]);

  return updated;
}

export async function rejectLeave(
  userId: string,
  leaveId: string,
  reason: string,
  ipAddress?: string,
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const existing = await verifyLeaveDept(leaveId, deptIds);

  if (existing.status !== LeaveStatus.PENDING_DH) {
    throw new Error(`Cannot reject: request is currently "${existing.status}".`);
  }

  const [updated] = await prisma.$transaction([
    prisma.departmentLeaveRequest.update({
      where: { id: leaveId },
      data:  {
        status:         LeaveStatus.DH_REJECTED,
        reviewedByDhId: hod.id,
        dhComment:      reason,
        dhReviewedAt:   new Date(),
      },
      select: { id: true, status: true },
    }),
    prisma.departmentHeadAuditLog.create({
      data: {
        userId,
        action:      DepartmentHeadAction.LEAVE_REJECTED,
        entityType:  'DepartmentLeaveRequest',
        entityId:    leaveId,
        description: `Faculty leave request rejected by Department Head. Reason: ${reason}`,
        metadata:    { previousStatus: existing.status, newStatus: LeaveStatus.DH_REJECTED, reason },
        ipAddress:   ipAddress ?? null,
      },
    }),
  ]);

  return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────────

export async function getNotifications(
  userId: string,
  params: { page?: number; limit?: number; unreadOnly?: boolean },
) {
  const page  = params.page  ?? 1;
  const limit = params.limit ?? 20;
  const skip  = (page - 1) * limit;

  const where: any = { userId };
  if (params.unreadOnly) where.isRead = false;

  const [total, notifications, unreadCount] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      skip,
      take:    limit,
      orderBy: { createdAt: 'desc' },
      select:  {
        id: true, title: true, message: true, type: true,
        isRead: true, entityType: true, entityId: true, createdAt: true,
      },
    }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  return { total, page, limit, totalPages: Math.ceil(total / limit), unreadCount, notifications };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const result = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data:  { isRead: true },
  });
  if (result.count === 0) throw new Error('Notification not found.');
  return { id: notificationId, isRead: true };
}

export async function markAllNotificationsRead(userId: string) {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data:  { isRead: true },
  });
  return { updatedCount: result.count };
}

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOG
// ─────────────────────────────────────────────────────────────────────────────

export async function getAuditLog(
  userId: string,
  params: { page?: number; limit?: number; search?: string; action?: string },
) {
  await resolveHoD(userId);
  const page  = params.page  ?? 1;
  const limit = params.limit ?? 20;
  const skip  = (page - 1) * limit;

  const where: any = { userId };
  if (params.action && params.action !== 'ALL') where.action = params.action;
  if (params.search) {
    where.OR = [
      { description: { contains: params.search, mode: 'insensitive' } },
      { entityType:  { contains: params.search, mode: 'insensitive' } },
    ];
  }

  const [total, logs] = await Promise.all([
    prisma.departmentHeadAuditLog.count({ where }),
    prisma.departmentHeadAuditLog.findMany({
      where,
      skip,
      take:    limit,
      orderBy: { createdAt: 'desc' },
      select:  {
        id: true, action: true, entityType: true, entityId: true,
        description: true, metadata: true, ipAddress: true, createdAt: true,
        user: { select: { fullName: true } },
      },
    }),
  ]);

  return { total, page, limit, totalPages: Math.ceil(total / limit), logs };
}

// ─────────────────────────────────────────────────────────────────────────────
// PROGRAMS MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

export async function getPrograms(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const whereClause: any = {
    departmentId: { in: deptIds },
  };

  // Filter by department's programType if specified
  if (programType) {
    whereClause.department = { programType };
  }

  const programs = await prisma.program.findMany({
    where:   whereClause,
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: {
      _count: {
        select: {
          studentRecords: true,
          courses:        true,
        },
      },
    },
  });

  return programs.map((p) => ({
    id:            p.id,
    name:          p.name,
    code:          p.code,
    description:   p.description,
    durationYears: p.durationYears,
    totalCredits:  p.totalCredits,
    isActive:      p.isActive,
    studentCount:  p._count.studentRecords,
    courseCount:   p._count.courses,
    createdAt:     p.createdAt,
  }));
}

export async function createProgram(
  userId: string,
  data: { name: string; code: string; description?: string; durationYears?: number; totalCredits?: number },
) {
  const hod = await resolveHoD(userId);
  const deptId = hod.departmentId; // new programs go to the parent (TVET) dept

  const codeUpper = data.code.trim().toUpperCase();
  const nameTrim  = data.name.trim();

  const existing = await prisma.program.findFirst({
    where: { OR: [{ code: codeUpper }, { name: nameTrim, departmentId: deptId }] },
  });
  if (existing) {
    throw new Error('A program with this name or code already exists.');
  }

  const program = await prisma.program.create({
    data: {
      name:          nameTrim,
      code:          codeUpper,
      description:   data.description?.trim() || null,
      durationYears: data.durationYears ?? 4,
      totalCredits:  data.totalCredits ?? 120,
      departmentId:  deptId,
      isActive:      true,
    },
  });

  return program;
}

export async function updateProgram(
  userId: string,
  programId: string,
  data: { name?: string; code?: string; description?: string; durationYears?: number; totalCredits?: number; isActive?: boolean },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const program = await prisma.program.findUnique({ where: { id: programId } });
  if (!program) throw new Error('Program not found.');
  if (!deptIds.includes(program.departmentId)) {
    throw new Error('Not authorized: program does not belong to your department.');
  }

  if (data.code && data.code.trim().toUpperCase() !== program.code) {
    const conflict = await prisma.program.findUnique({ where: { code: data.code.trim().toUpperCase() } });
    if (conflict) throw new Error('A program with this code already exists.');
  }

  const updated = await prisma.program.update({
    where: { id: programId },
    data: {
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.code ? { code: data.code.trim().toUpperCase() } : {}),
      ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
      ...(data.durationYears ? { durationYears: data.durationYears } : {}),
      ...(data.totalCredits ? { totalCredits: data.totalCredits } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
  });

  return updated;
}

export async function toggleProgramStatus(userId: string, programId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const program = await prisma.program.findUnique({ where: { id: programId } });
  if (!program) throw new Error('Program not found.');
  if (!deptIds.includes(program.departmentId)) {
    throw new Error('Not authorized: program does not belong to your department.');
  }

  return prisma.program.update({
    where: { id: programId },
    data:  { isActive: !program.isActive },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// COURSE MANAGEMENT
// ─────────────────────────────────────────────────────────────────────

/**
 * Add course offering to a specific semester
 * Creates or finds course, then creates offering linked to semester
 */
export async function addCourseOffering(
  userId: string,
  semesterId: string,
  data: {
    courseCode: string;
    courseName: string;
    description?: string;
    creditHours?: number;
    ects?: number;
    section?: string;
    capacity?: number;
    programType?: 'TVET' | 'SHORT_PROGRAM';
  },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  // Verify semester exists and is active
  const semester = await prisma.semester.findUnique({
    where: { id: semesterId },
    include: { academicYear: { select: { name: true } } },
  });
  if (!semester) {
    throw new Error('Semester not found.');
  }
  if (!semester.isActive) {
    throw new Error('Cannot add courses to an inactive semester.');
  }

  // Determine program type from semester or data
  const programType = data.programType || semester.programType;

  // Validate program type matches semester
  if (data.programType && data.programType !== semester.programType) {
    throw new Error(`Cannot add ${data.programType} course to ${semester.programType} semester. Please select the correct semester for your program type.`);
  }

  // Determine department ID (use child department for Short Programs)
  let deptId = hod.departmentId;
  if (programType === 'SHORT_PROGRAM') {
    const childDept = await prisma.department.findFirst({
      where: { parentId: hod.departmentId, isActive: true, programType: 'SHORT_PROGRAM' },
      select: { id: true },
    });
    if (childDept) deptId = childDept.id;
  }

  // Verify HOD has access to this department
  if (!deptIds.includes(deptId)) {
    throw new Error('You do not have permission to add courses to this department.');
  }

  const codeUpper = data.courseCode.trim().toUpperCase();
  const nameTrim = data.courseName.trim();

  // Find or create course
  let course = await prisma.course.findFirst({
    where: {
      code: codeUpper,
      departmentId: { in: deptIds },
      programType,
    },
  });

  if (!course) {
    // Create new course
    course = await prisma.course.create({
      data: {
        code: codeUpper,
        name: nameTrim,
        description: data.description?.trim() || null,
        creditHours: data.creditHours ?? 3,
        ects: data.ects ?? 4,
        programType,
        departmentId: deptId,
        status: 'ACTIVE', // Courses created through offerings are active
      },
    });
  }

  // Check if offering already exists for this course, semester, and section
  const existingOffering = await prisma.courseOffering.findFirst({
    where: {
      courseId: course.id,
      semesterId,
      section: data.section || 'A',
    },
  });

  if (existingOffering) {
    throw new Error(`Course ${course.code} section ${data.section || 'A'} already exists for this semester.`);
  }

  // Create course offering
  const offering = await prisma.courseOffering.create({
    data: {
      courseId: course.id,
      semesterId,
      section: data.section || 'A',
      capacity: data.capacity ?? 40,
      status: 'ACTIVE',
      programType,
    },
    include: {
      course: {
        select: {
          id: true,
          code: true,
          name: true,
          creditHours: true,
          ects: true,
          programType: true,
        },
      },
      semester: {
        select: {
          id: true,
          name: true,
          academicYear: { select: { name: true } },
        },
      },
    },
  });

  // Log the action
  await prisma.departmentHeadAuditLog.create({
    data: {
      userId,
      action: DepartmentHeadAction.OFFERING_APPROVED,
      entityType: 'CourseOffering',
      entityId: offering.id,
      description: `HOD added course offering ${course.code} section ${offering.section} to ${semester.name}`,
      metadata: {
        courseId: course.id,
        courseCode: course.code,
        courseName: course.name,
        semesterId,
        semesterName: semester.name,
        section: offering.section,
        capacity: offering.capacity,
      },
    },
  });

  return {
    offering,
    course,
    semester: offering.semester,
  };
}

export async function getCourses(
  userId: string,
  params: { search?: string; status?: string; programType?: string; semesterId?: string },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  // Get semesters for this HOD's department(s) program type
  const deptProgramTypes = await prisma.department.findMany({
    where: { id: { in: deptIds } },
    select: { programType: true },
  });
  const programTypes = [...new Set(deptProgramTypes.map(d => d.programType))];

  // Get all active semesters for the program type(s)
  const semesters = await prisma.semester.findMany({
    where: {
      programType: { in: programTypes },
      isActive: true,
    },
    include: {
      academicYear: {
        select: {
          name: true,
        },
      },
    },
    orderBy: [
      { isCurrent: 'desc' },
      { startDate: 'desc' },
    ],
  });

  // Get current semester for banner display
  const currentSemester = semesters.find(s => s.isCurrent) || semesters[0] || null;

  // If no semesterId specified, use current semester
  const targetSemesterId = params.semesterId || currentSemester?.id;

  if (!targetSemesterId) {
    return {
      courses: [],
      currentSemester: null,
      semesters: [],
    };
  }

  // Query courses through CourseOffering filtered by semester
  const offerings = await prisma.courseOffering.findMany({
    where: {
      semesterId: targetSemesterId,
      course: {
        departmentId: { in: deptIds },
        ...(params.status && params.status !== 'ALL' ? { status: params.status as CourseStatus } : {}),
        ...(params.programType && params.programType !== 'ALL' ? { programType: params.programType as ProgramType } : {}),
        ...(params.search ? {
          OR: [
            { name: { contains: params.search, mode: 'insensitive' as any } },
            { code: { contains: params.search, mode: 'insensitive' as any } },
          ],
        } : {}),
      },
    },
    include: {
      course: {
        include: {
          _count: {
            select: {
              offerings: {
                where: {
                  semesterId: targetSemesterId,
                },
              },
            },
          },
        },
      },
      instructor: {
        include: {
          user: {
            select: {
              fullName: true,
            },
          },
        },
      },
      enrollments: {
        include: {
          grade: {
            select: {
              id: true,
            },
          },
        },
      },
      semester: {
        include: {
          academicYear: {
            select: {
              name: true,
            },
          },
        },
      },
    },
    orderBy: [
      { course: { code: 'asc' } },
    ],
  });

  // Group by course (multiple offerings per course possible)
  const courseMap = new Map<string, {
    course: any;
    offerings: any[];
  }>();

  for (const offering of offerings) {
    if (!courseMap.has(offering.course.id)) {
      courseMap.set(offering.course.id, {
        course: offering.course,
        offerings: [],
      });
    }
    courseMap.get(offering.course.id)!.offerings.push(offering);
  }

  const courses = Array.from(courseMap.values()).map(({ course, offerings }) => {
    // Get unique instructors from all offerings
    const instructors = offerings
      .filter(o => o.instructor)
      .map(o => o.instructor!.user.fullName)
      .filter((name, index, self) => self.indexOf(name) === index);

    // Check if any grades exist
    const hasGrades = offerings.some(offering => 
      offering.enrollments.some((enrollment: any) => enrollment.grade !== null)
    );

    return {
      id:            course.id,
      code:          course.code,
      name:          course.name,
      description:   course.description,
      creditHours:   course.creditHours,
      ects:          course.ects,
      status:        course.status,
      programType:   course.programType,
      sectionsCount: course._count.offerings,
      instructors:   instructors.length > 0 ? instructors : null,
      hasGrades:     hasGrades,
      createdAt:     course.createdAt,
    };
  });

  return {
    courses,
    currentSemester: currentSemester ? {
      id: currentSemester.id,
      name: currentSemester.name,
      academicYear: currentSemester.academicYear.name,
    } : null,
    semesters: semesters.map(s => ({
      id: s.id,
      name: s.name,
      academicYear: s.academicYear.name,
      isCurrent: s.isCurrent,
      startDate: s.startDate,
      endDate: s.endDate,
    })),
  };
}

export async function enrollApprovedStudentsForCourse(courseId: string): Promise<number> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: { department: true },
  });
  if (!course || course.status !== 'ACTIVE') return 0;

  // 1. Resolve current semester matching programType, or fallback to current semester
  const currentSemester = await prisma.semester.findFirst({
    where: {
      isCurrent: true,
      programType: course.programType,
    },
  }) || await prisma.semester.findFirst({
    where: { isCurrent: true },
  });

  if (!currentSemester) return 0;

  // 2. Find or create CourseOffering for this course in the current semester with status ACTIVE
  let offering = await prisma.courseOffering.findFirst({
    where: {
      courseId: course.id,
      semesterId: currentSemester.id,
    },
  });

  if (!offering) {
    offering = await prisma.courseOffering.create({
      data: {
        courseId: course.id,
        semesterId: currentSemester.id,
        section: 'A',
        capacity: 40,
        status: 'ACTIVE',
        programType: course.programType,
      },
    });
  } else if (offering.status !== 'ACTIVE') {
    offering = await prisma.courseOffering.update({
      where: { id: offering.id },
      data: { status: 'ACTIVE' },
    });
  }

  // 3. Find department family IDs (parent + child branches)
  const deptIds = await resolveDepartmentFamilyIds(course.departmentId);

  // 4. Find all eligible students:
  // - in this department family
  // - status is ACTIVE
  // - programType matches the course's programType
  // - Finance Officer verified: studentProfile.paymentVerifiedByFinance === true
  // - Registrar approved: application.status === 'ACCEPTED'
  const eligibleStudents = await prisma.studentRecord.findMany({
    where: {
      departmentId: { in: deptIds },
      status: 'ACTIVE',
      programType: course.programType,
      user: {
        studentProfile: {
          paymentVerifiedByFinance: true,
        },
        application: {
          status: 'ACCEPTED',
        },
      },
    },
    select: { id: true, userId: true },
  });

  let enrolledCount = 0;
  for (const st of eligibleStudents) {
    await prisma.enrollment.upsert({
      where: {
        studentRecordId_courseOfferingId: {
          studentRecordId: st.id,
          courseOfferingId: offering.id,
        },
      },
      update: {
        status: 'ACTIVE',
        droppedAt: null,
        dropReason: null,
      },
      create: {
        studentRecordId: st.id,
        courseOfferingId: offering.id,
        status: 'ACTIVE',
        enrolledAt: new Date(),
      },
    });
    enrolledCount++;
  }

  return enrolledCount;
}

export async function createCourse(
  userId: string,
  data: { code: string; name: string; description?: string; creditHours?: number; ects?: number; programType?: string },
) {
  const hod = await resolveHoD(userId);
  let deptId = hod.departmentId;

  // If this is a Short Program course, assign to child department if one exists
  if (data.programType === 'SHORT_PROGRAM') {
    const childDept = await prisma.department.findFirst({
      where: { parentId: hod.departmentId, isActive: true },
      select: { id: true },
    });
    if (childDept) deptId = childDept.id;
  }

  const codeUpper = data.code.trim().toUpperCase();
  const nameTrim  = data.name.trim();

  const deptIds = await resolveDeptIds(hod);
  const existing = await prisma.course.findFirst({
    where: { 
      code: codeUpper, 
      departmentId: { in: deptIds },
      programType: (data.programType as any) || 'TVET',
    },
  });
  if (existing) {
    throw new Error('A course with this code already exists in your department.');
  }

  // Newly created course starts as INACTIVE (DRAFT / UNPUBLISHED)
  // It will NOT appear in student's "My Courses" until HOD clicks "Publish Course"
  const course = await prisma.course.create({
    data: {
      code:         codeUpper,
      name:         nameTrim,
      description:  data.description?.trim() || null,
      creditHours:  data.creditHours ?? 3,
      ects:         data.ects ?? 4,
      programType:  (data.programType as any) || 'TVET',
      departmentId: deptId,
      status:       'INACTIVE',
    },
  });

  return course;
}

export async function updateCourse(
  userId: string,
  courseId: string,
  data: { code?: string; name?: string; description?: string; creditHours?: number; ects?: number; status?: string },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw new Error('Course not found.');
  if (!deptIds.includes(course.departmentId)) {
    throw new Error('Not authorized: course does not belong to your department.');
  }

  // Check if course has any grades/assessments recorded
  const offeringsWithGrades = await prisma.courseOffering.findFirst({
    where: {
      courseId,
      enrollments: {
        some: {
          grade: {
            isNot: null,
          },
        },
      },
    },
  });

  if (offeringsWithGrades) {
    throw new Error('Cannot edit course: grades/assessments have already been recorded by instructors.');
  }

  // Check if course has any offerings with assigned instructors (locked)
  const offeringWithInstructor = await prisma.courseOffering.findFirst({
    where: {
      courseId,
      instructorId: { not: null },
    },
  });

  if (offeringWithInstructor) {
    throw new Error('This course cannot be edited because a teacher has been assigned to it.');
  }

  if (data.code && data.code.trim().toUpperCase() !== course.code) {
    const conflict = await prisma.course.findFirst({
      where: { code: data.code.trim().toUpperCase(), departmentId: { in: deptIds }, id: { not: courseId } },
    });
    if (conflict) throw new Error('A course with this code already exists in your department.');
  }

  return prisma.course.update({
    where: { id: courseId },
    data: {
      ...(data.code ? { code: data.code.trim().toUpperCase() } : {}),
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
      ...(data.creditHours ? { creditHours: data.creditHours } : {}),
      ...(data.ects ? { ects: data.ects } : {}),
      ...(data.status ? { status: data.status as any } : {}),
    },
  });
}

/**
 * Publish a single course to the current semester and auto-enroll approved students.
 */
export async function publishCourse(userId: string, courseId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw new Error('Course not found.');
  if (!deptIds.includes(course.departmentId)) {
    throw new Error('Not authorized: course does not belong to your department.');
  }

  // Update course status to ACTIVE (PUBLISHED)
  const updatedCourse = await prisma.course.update({
    where: { id: courseId },
    data: { status: 'ACTIVE' },
  });

  // Automatically activate offering and enroll approved students
  const enrolledStudentsCount = await enrollApprovedStudentsForCourse(courseId);

  // Department Head audit log
  await prisma.departmentHeadAuditLog.create({
    data: {
      userId,
      action: DepartmentHeadAction.OFFERING_APPROVED,
      entityType: 'Course',
      entityId: courseId,
      description: `Course ${course.code} published by Department Head. ${enrolledStudentsCount} approved students enrolled.`,
      metadata: { code: course.code, name: course.name, enrolledStudentsCount },
    },
  }).catch(() => {});

  return {
    success: true,
    course: updatedCourse,
    enrolledStudentsCount,
  };
}

/**
 * Unpublish/deactivate a course: status becomes INACTIVE, offerings become DRAFT,
 * and enrollments are dropped so it no longer appears in student's My Courses.
 */
export async function unpublishCourse(userId: string, courseId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw new Error('Course not found.');
  if (!deptIds.includes(course.departmentId)) {
    throw new Error('Not authorized: course does not belong to your department.');
  }

  // Check if any grades exist for this course
  const offerings = await prisma.courseOffering.findMany({
    where: { courseId },
    select: { 
      id: true,
      enrollments: {
        include: {
          grade: {
            select: { id: true },
          },
        },
      },
    },
  });

  const hasGrades = offerings.some(offering => 
    offering.enrollments.some(enrollment => enrollment.grade !== null)
  );

  if (hasGrades) {
    throw new Error('Cannot unpublish course: grades/assessments have already been recorded by instructors.');
  }

  // Set course status to INACTIVE (DRAFT / UNPUBLISHED)
  const updatedCourse = await prisma.course.update({
    where: { id: courseId },
    data: { status: 'INACTIVE' },
  });

  // Update offerings for this course to DRAFT
  await prisma.courseOffering.updateMany({
    where: { courseId },
    data: { status: 'DRAFT' },
  });

  // Drop active enrollments for this course
  if (offerings.length > 0) {
    await prisma.enrollment.updateMany({
      where: {
        courseOfferingId: { in: offerings.map(o => o.id) },
        status: 'ACTIVE',
      },
      data: {
        status: 'DROPPED',
        droppedAt: new Date(),
        dropReason: 'Course unpublished by Department Head',
      },
    });
  }

  // Audit log
  await prisma.departmentHeadAuditLog.create({
    data: {
      userId,
      action: DepartmentHeadAction.OFFERING_REJECTED,
      entityType: 'Course',
      entityId: courseId,
      description: `Course ${course.code} unpublished by Department Head.`,
      metadata: { code: course.code, name: course.name },
    },
  }).catch(() => {});

  return updatedCourse;
}

export async function toggleCourseStatus(userId: string, courseId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw new Error('Course not found.');
  if (!deptIds.includes(course.departmentId)) {
    throw new Error('Not authorized: course does not belong to your department.');
  }

  if (course.status === 'ACTIVE') {
    return unpublishCourse(userId, courseId);
  } else {
    const res = await publishCourse(userId, courseId);
    return res.course;
  }
}

/**
 * Delete or deactivate a course based on its academic history.
 * 
 * DELETION RULES (database-driven):
 * - If course has NO offerings, program courses, or prerequisites: ALLOW permanent deletion
 * - If course has offerings but NO enrollments/grades/assessments: ALLOW permanent deletion
 * - If course has enrollments, grades, assessments, or curriculum links: REQUIRE deactivation
 * 
 * This preserves academic history while allowing cleanup of unused courses.
 */
export async function deleteCourse(userId: string, courseId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  
  // Fetch course with all relationships that indicate academic history
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      offerings: {
        include: {
          enrollments: {
            include: {
              grade: true,
            },
          },
          assignments: {
            select: { id: true },
          },
          quizzes: {
            select: { id: true },
          },
          classSessions: {
            select: { id: true },
          },
        },
      },
      programCourses: {
        select: { id: true },
      },
      prerequisites: {
        select: { id: true },
      },
      requiredBy: {
        select: { id: true },
      },
    },
  });

  if (!course) {
    throw new Error('Course not found.');
  }

  if (!deptIds.includes(course.departmentId)) {
    throw new Error('You are not authorized to modify courses in this department.');
  }

  // Check if course is part of any program curriculum
  const isInCurriculum = course.programCourses.length > 0;
  
  // Check if course has prerequisite relationships
  const hasPrerequisiteLinks = course.prerequisites.length > 0 || course.requiredBy.length > 0;

  // Check if course has any enrollments
  const hasEnrollments = course.offerings.some(offering => offering.enrollments.length > 0);

  // Check if any grades have been published
  const hasGrades = course.offerings.some(offering =>
    offering.enrollments.some(enrollment => enrollment.grade !== null)
  );

  // Check if course has assignments or quizzes
  const hasAssessments = course.offerings.some(offering =>
    offering.assignments.length > 0 || offering.quizzes.length > 0
  );

  // Check if course has class sessions (attendance history)
  const hasClassSessions = course.offerings.some(offering => offering.classSessions.length > 0);

  // Check if course has any offerings at all
  const hasOfferings = course.offerings.length > 0;

  // Determine if course has protected academic history
  const hasProtectedHistory = 
    isInCurriculum ||
    hasPrerequisiteLinks ||
    hasEnrollments ||
    hasGrades ||
    hasAssessments ||
    hasClassSessions;

  // If course has protected history, require deactivation instead of deletion
  if (hasProtectedHistory) {
    const reasons: string[] = [];
    if (hasGrades) reasons.push('published grades');
    if (hasEnrollments && !hasGrades) reasons.push('student enrollments');
    if (hasAssessments) reasons.push('assignments or quizzes');
    if (hasClassSessions) reasons.push('attendance records');
    if (isInCurriculum) reasons.push('program curriculum links');
    if (hasPrerequisiteLinks) reasons.push('prerequisite relationships');

    throw new Error(
      `Cannot permanently delete this course because it has ${reasons.join(', ')}. ` +
      `To remove this course from active use, please deactivate it instead. ` +
      `Deactivation preserves academic history while preventing new enrollments.`
    );
  }

  // Course has no protected history - safe to delete permanently
  // This handles:
  // 1. Courses with no offerings at all (test/draft courses)
  // 2. Courses with offerings but no enrollments or assessments (unused offerings)
  
  try {
    await prisma.course.delete({ where: { id: courseId } });
    
    return {
      success: true,
      message: `Course ${course.code} has been permanently deleted.`,
      action: 'deleted',
    };
  } catch (error: any) {
    // Handle any unexpected foreign key constraints
    if (error.code === 'P2003' || error.code === 'P2014') {
      throw new Error(
        'Cannot delete this course due to existing database references. ' +
        'Please deactivate the course instead to preserve academic records.'
      );
    }
    throw error;
  }
}

/**
 * Deactivate a course (soft delete) - prevents new use while preserving history.
 * Deactivated courses:
 * - Cannot be assigned to new offerings
 * - Cannot be enrolled by new students
 * - Remain visible in historical records (transcripts, grades, etc.)
 * - Can be reactivated if needed
 */
export async function deactivateCourse(userId: string, courseId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      departmentId: true,
    },
  });

  if (!course) {
    throw new Error('Course not found.');
  }

  if (!deptIds.includes(course.departmentId)) {
    throw new Error('You are not authorized to modify courses in this department.');
  }

  if (course.status === 'INACTIVE') {
    throw new Error('This course is already deactivated.');
  }

  // Update course status to INACTIVE
  const updated = await prisma.course.update({
    where: { id: courseId },
    data: { status: 'INACTIVE' },
  });

  return {
    success: true,
    message: `Course ${course.code} has been deactivated. It will no longer be available for new enrollments, but historical records are preserved.`,
    action: 'deactivated',
    course: updated,
  };
}

/**
 * Reactivate a previously deactivated course.
 */
export async function reactivateCourse(userId: string, courseId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      departmentId: true,
    },
  });

  if (!course) {
    throw new Error('Course not found.');
  }

  if (!deptIds.includes(course.departmentId)) {
    throw new Error('You are not authorized to modify courses in this department.');
  }

  if (course.status === 'ACTIVE') {
    throw new Error('This course is already active.');
  }

  // Update course status to ACTIVE
  const updated = await prisma.course.update({
    where: { id: courseId },
    data: { status: 'ACTIVE' },
  });

  return {
    success: true,
    message: `Course ${course.code} has been reactivated and is now available for use.`,
    action: 'reactivated',
    course: updated,
  };
}

/**
 * Publish all courses in HOD's department to the current semester.
 * Sets status=ACTIVE, activates course offerings, and auto-enrolls approved students.
 */
export async function publishAllCourses(userId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  // Get current semester
  const currentSemester = await prisma.semester.findFirst({
    where: { isCurrent: true },
    select: { id: true, name: true },
  });

  if (!currentSemester) {
    throw new Error('No active semester found. Please contact the registrar to set up the current semester.');
  }

  // Get all courses from HOD's departments
  const allCourses = await prisma.course.findMany({
    where: {
      departmentId: { in: deptIds },
    },
    select: {
      id: true,
      code: true,
      name: true,
      programType: true,
      status: true,
    },
  });

  if (allCourses.length === 0) {
    throw new Error('No courses found in your department to publish.');
  }

  // Activate all courses to ACTIVE (PUBLISHED)
  await prisma.course.updateMany({
    where: {
      id: { in: allCourses.map(c => c.id) },
    },
    data: { status: 'ACTIVE' },
  });

  let totalEnrolledCount = 0;
  const publishedCoursesList: { code: string; name: string }[] = [];

  for (const c of allCourses) {
    const enrolled = await enrollApprovedStudentsForCourse(c.id);
    totalEnrolledCount += enrolled;
    publishedCoursesList.push({ code: c.code, name: c.name });
  }

  return {
    semesterName: currentSemester.name,
    publishedCount: allCourses.length,
    enrolledStudentsCount: totalEnrolledCount,
    publishedCourses: publishedCoursesList,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// INSTRUCTORS & WORKLOAD MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

export async function getInstructors(
  userId: string,
  params: { search?: string; isActive?: boolean; programType?: 'TVET' | 'SHORT_PROGRAM' },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const where: any = { departmentId: { in: deptIds } };
  if (params.isActive !== undefined) where.isActive = params.isActive;
  if (params.programType) {
    where.OR = [
      { department: { programType: params.programType } },
      { offerings: { some: { programType: params.programType } } },
    ];
  }
  if (params.search) {
    const searchFilter = {
      OR: [
        { fullName: { contains: params.search, mode: 'insensitive' } },
        { email:    { contains: params.search, mode: 'insensitive' } },
      ],
    };
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { user: searchFilter }];
      delete where.OR;
    } else {
      where.user = searchFilter;
    }
  }

  const instructors = await prisma.instructorRecord.findMany({
    where,
    orderBy: { user: { fullName: 'asc' } },
    select: {
      id: true,
      userId: true,
      employeeId: true,
      title: true,
      specialization: true,
      isActive: true,
      createdAt: true,
      user: {
        select: { id: true, fullName: true, email: true, phone: true },
      },
      offerings: {
        where: {
          semester: { isCurrent: true },
          ...(params.programType ? { programType: params.programType } : {}),
        },
        select: {
          id: true,
          section: true,
          course: { select: { id: true, name: true, code: true, ects: true, creditHours: true } },
          _count: { select: { enrollments: true } },
        },
      },
    },
  });

  return instructors.map((inst) => {
    const totalEcts = inst.offerings.reduce((sum, o) => sum + (o.course.ects || 0), 0);
    const totalCredits = inst.offerings.reduce((sum, o) => sum + (o.course.creditHours || 0), 0);
    const totalStudents = inst.offerings.reduce((sum, o) => sum + (o._count?.enrollments || 0), 0);

    return {
      id:             inst.id,
      employeeId:     inst.employeeId,
      title:          inst.title,
      specialization: inst.specialization,
      isActive:       inst.isActive,
      joinedAt:       inst.createdAt.toISOString(),
      user: {
        fullName: inst.user.fullName,
        email:    inst.user.email,
        phone:    inst.user.phone,
      },
      assignedOfferings:  inst.offerings.length,
      totalCreditHours:   totalCredits,
      totalEcts:          totalEcts,
      workload: {
        activeSectionsCount: inst.offerings.length,
        totalEcts,
        totalCredits,
        totalStudents,
      },
      currentOfferings: inst.offerings.map((o) => ({
        offeringId:  o.id,
        courseCode:  o.course.code,
        courseName:  o.course.name,
        section:     o.section,
        enrollments: o._count.enrollments,
      })),
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// CLASSES & SECTIONS (CourseOfferings)
// ─────────────────────────────────────────────────────────────────────────────

export async function getClasses(
  userId: string,
  params: { semesterId?: string; courseId?: string; search?: string; programType?: 'TVET' | 'SHORT_PROGRAM' },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);

  const where: any = {
    course: { departmentId: { in: deptIds } },
  };
  
  // Program type filter
  if (params.programType) {
    where.programType = params.programType;
  }
  
  if (params.semesterId && params.semesterId !== 'ALL') {
    where.semesterId = params.semesterId;
  } else if (!params.semesterId) {
    // default to current semester if available
    where.semester = { isCurrent: true };
  }
  if (params.courseId) where.courseId = params.courseId;
  if (params.search) {
    where.course = {
      ...where.course,
      OR: [
        { name: { contains: params.search, mode: 'insensitive' } },
        { code: { contains: params.search, mode: 'insensitive' } },
      ],
    };
  }

  const offerings = await prisma.courseOffering.findMany({
    where,
    orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
    include: {
      course:     { select: { id: true, code: true, name: true, ects: true, creditHours: true, programType: true } },
      semester:   { select: { id: true, name: true, isCurrent: true, academicYear: { select: { name: true } } } },
      room:       { select: { id: true, name: true, building: true, capacity: true } },
      instructor: {
        select: {
          id: true, employeeId: true, title: true,
          user: { select: { id: true, fullName: true, email: true } },
        },
      },
      timetables: {
        select: { id: true, dayOfWeek: true, startTime: true, endTime: true },
      },
      _count: {
        select: {
          enrollments: true,
          classSessions: true,
        },
      },
    },
  });

  return offerings.map((o) => ({
    id:                   o.id,
    courseId:             o.course.id,
    courseCode:           o.course.code,
    courseName:           o.course.name,
    ects:                 o.course.ects,
    creditHours:          o.course.creditHours,
    programType:          o.programType,
    shortProgramDuration: o.shortProgramDuration,
    section:              o.section,
    capacity:             o.capacity,
    enrolledCount:        o._count.enrollments,
    status:               o.status,
    semester: {
      id:           o.semester.id,
      name:         o.semester.name,
      academicYear: o.semester.academicYear.name,
      isCurrent:    o.semester.isCurrent,
    },
    room: o.room ? {
      id:       o.room.id,
      name:     o.room.name,
      building: o.room.building,
      capacity: o.room.capacity,
    } : null,
    instructor: o.instructor ? {
      id:         o.instructor.id,
      name:       o.instructor.user.fullName,
      email:      o.instructor.user.email,
      employeeId: o.instructor.employeeId,
      title:      o.instructor.title,
    } : null,
    timetables: o.timetables,
    sessionsCount: o._count.classSessions,
  }));
}

export async function createClassSection(
  userId: string,
  data: {
    courseId: string;
    semesterId: string;
    section: string;
    capacity?: number;
    roomId?: string;
    instructorId?: string;
  },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const course = await prisma.course.findUnique({ where: { id: data.courseId } });
  if (!course) throw new Error('Course not found.');
  if (!deptIds.includes(course.departmentId)) {
    throw new Error('Not authorized: course does not belong to your department.');
  }

  const sectionUpper = data.section.trim().toUpperCase() || 'A';

  // Check section uniqueness
  const existing = await prisma.courseOffering.findUnique({
    where: {
      courseId_semesterId_section: {
        courseId:   data.courseId,
        semesterId: data.semesterId,
        section:    sectionUpper,
      },
    },
  });
  if (existing) {
    throw new Error(`Section "${sectionUpper}" already exists for this course and semester.`);
  }

  // Validate instructor if provided
  if (data.instructorId) {
    const inst = await prisma.instructorRecord.findUnique({ where: { id: data.instructorId } });
    if (!inst || !inst.isActive) throw new Error('Instructor not found or inactive.');
  }

  const offering = await prisma.courseOffering.create({
    data: {
      courseId:     data.courseId,
      semesterId:   data.semesterId,
      section:      sectionUpper,
      capacity:     data.capacity ?? 40,
      roomId:       data.roomId || null,
      instructorId: data.instructorId || null,
      status:       data.instructorId ? 'INSTRUCTOR_ASSIGNED' : 'SCHEDULED',
      programType:  course.programType,
    },
  });

  return offering;
}

export async function updateClassSection(
  userId: string,
  offeringId: string,
  data: { section?: string; capacity?: number; roomId?: string | null; status?: string },
) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  const offering = await verifyOfferingDept(offeringId, deptIds);

  return prisma.courseOffering.update({
    where: { id: offeringId },
    data: {
      ...(data.section ? { section: data.section.trim().toUpperCase() } : {}),
      ...(data.capacity ? { capacity: data.capacity } : {}),
      ...(data.roomId !== undefined ? { roomId: data.roomId } : {}),
      ...(data.status ? { status: data.status as any } : {}),
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// COURSE ASSIGNMENT (HOD Instructor -> Course/Class Assignment)
// ─────────────────────────────────────────────────────────────────────────────

export async function getCourseAssignments(userId: string, params?: { semesterId?: string; programType?: 'TVET' | 'SHORT_PROGRAM' }) {
  const hod = await resolveHoD(userId);
  const deptId  = hod.departmentId;
  const deptIds = await resolveDeptIds(hod);

  const semesterId = params?.semesterId;
  const programType = params?.programType;

  const where: any = {
    course: { departmentId: { in: deptIds } },
  };
  
  if (programType) {
    where.programType = programType;
  }
  
  if (semesterId && semesterId !== 'ALL') {
    where.semesterId = semesterId;
  } else {
    where.semester = { isCurrent: true };
  }

  const [offerings, instructors] = await Promise.all([
    prisma.courseOffering.findMany({
      where,
      orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
      include: {
        course:     { select: { id: true, code: true, name: true, ects: true, creditHours: true } },
        semester:   { select: { id: true, name: true, isCurrent: true } },
        instructor: {
          select: {
            id: true, employeeId: true, title: true, departmentId: true,
            user: { select: { id: true, fullName: true, email: true } },
          },
        },
        _count: { select: { enrollments: true } },
      },
    }),
    // All active instructors college-wide.
    // Own-dept instructors are surfaced first; cross-dept instructors are clearly labelled.
    // The instructor's home department and employee record remain unchanged.
    prisma.instructorRecord.findMany({
      where: { isActive: true },
      include: {
        user:       { select: { id: true, fullName: true, email: true } },
        department: { select: { id: true, name: true } },
        _count:     { select: { offerings: { where: { semester: { isCurrent: true } } } } },
      },
      orderBy: { user: { fullName: 'asc' } },
    }),
  ]);

  return {
    assignments: offerings.map((o) => ({
      offeringId:    o.id,
      section:       o.section,
      capacity:      o.capacity,
      enrolledCount: o._count.enrollments,
      status:        o.status,
      course: {
        id:          o.course.id,
        code:        o.course.code,
        name:        o.course.name,
        creditHours: o.course.creditHours,
      },
      semester: {
        id:   o.semester.id,
        name: o.semester.name,
      },
      instructor: o.instructor ? {
        id:           o.instructor.id,
        employeeId:   o.instructor.employeeId,
        departmentId: o.instructor.departmentId,
        isOwnDept:    o.instructor.departmentId === deptId,
        user: { fullName: o.instructor.user.fullName },
      } : null,
    })),
    instructors: instructors.map((i) => ({
      id:               i.id,
      employeeId:       i.employeeId,
      specialization:   i.specialization,
      departmentId:     i.departmentId,
      departmentName:   i.department?.name ?? '',
      isOwnDept:        i.departmentId === deptId,
      assignedOfferings: i._count.offerings,
      user: { fullName: i.user.fullName },
    })),
    semesters: [],
  };
}

export async function assignInstructorToOffering(
  userId: string,
  data: { offeringId: string; instructorId: string },
) {
  const hod = await resolveHoD(userId);
  const deptId  = hod.departmentId;
  const deptIds = await resolveDeptIds(hod);

  // 1. Verify offering belongs to HOD's department (parent or child branch)
  const offering = await prisma.courseOffering.findUnique({
    where:   { id: data.offeringId },
    include: {
      course:   { select: { departmentId: true, name: true, code: true } },
      semester: { select: { id: true, name: true, isClosed: true } },
    },
  });
  if (!offering) throw new Error('Course offering not found.');
  if (!deptIds.includes(offering.course.departmentId)) {
    throw new Error('Not authorized: this course offering does not belong to your department.');
  }

  // 2. Check if academic period is closed
  if (offering.semester?.isClosed) {
    throw new Error(`Cannot assign instructors: academic period "${offering.semester.name}" is closed.`);
  }

  // 3. Verify instructor is active and belongs to authorized department
  const instructor = await prisma.instructorRecord.findUnique({
    where:   { id: data.instructorId },
    include: {
      user:       { select: { id: true, fullName: true } },
      department: { select: { name: true } },
    },
  });
  if (!instructor || !instructor.isActive) {
    throw new Error('Selected instructor is not active or not found.');
  }

  // 4. Verify instructor belongs to HOD's authorized department family
  if (!deptIds.includes(instructor.departmentId)) {
    throw new Error('Cannot assign instructor from another department. Instructor must belong to your department or its branches.');
  }

  // 5. Duplicate-assignment guard: same instructor already on this exact offering
  if (offering.instructorId === data.instructorId) {
    throw new Error(`${instructor.user.fullName} is already assigned to this class section.`);
  }

  // 6. Schedule conflict detection: check if the instructor is already committed
  //    to another section with overlapping timetable slots in the same semester
  if (offering.semesterId) {
    const timetableSlots = await prisma.timetableSlot.findMany({
      where:  { courseOfferingId: data.offeringId },
      select: { dayOfWeek: true, startTime: true, endTime: true },
    });

    if (timetableSlots.length > 0) {
      // Other offerings in the same semester already assigned to this instructor
      const otherOfferings = await prisma.courseOffering.findMany({
        where: {
          instructorId: data.instructorId,
          semesterId:   offering.semesterId,
          id:           { not: data.offeringId },
        },
        include: {
          course:     { select: { code: true, name: true } },
          timetables: { select: { dayOfWeek: true, startTime: true, endTime: true } },
        },
      });

      for (const other of otherOfferings) {
        for (const slot of timetableSlots) {
          for (const otherSlot of other.timetables) {
            const sameDay = slot.dayOfWeek === otherSlot.dayOfWeek;
            // String comparison works for "HH:MM" format
            const overlaps = sameDay &&
              slot.startTime < otherSlot.endTime &&
              otherSlot.startTime < slot.endTime;
            if (overlaps) {
              throw new Error(
                `Schedule conflict: ${instructor.user.fullName} is already teaching ` +
                `${other.course.code} on day ${slot.dayOfWeek} ` +
                `${slot.startTime}–${slot.endTime}.`
              );
            }
          }
        }
      }
    }
  }

  // 7. Update offering
  const updated = await prisma.courseOffering.update({
    where: { id: data.offeringId },
    data: {
      instructorId: data.instructorId,
      status:       offering.status === 'DRAFT' ? 'INSTRUCTOR_ASSIGNED' : offering.status,
    },
    include: {
      instructor: {
        include: { user: { select: { fullName: true } } },
      },
    },
  });

  // 8. Create audit log entry
  await prisma.departmentHeadAuditLog.create({
    data: {
      userId:     userId,
      action:     DepartmentHeadAction.OFFERING_INSTRUCTOR_ASSIGNED,
      entityType: 'CourseOffering',
      entityId:   data.offeringId,
      description: `Assigned instructor ${instructor.user.fullName} to ${offering.course.code} Section ${offering.section}`,
      metadata: {
        hodId:          hod.id,
        instructorId:   data.instructorId,
        instructorName: instructor.user.fullName,
        courseCode:     offering.course.code,
        courseName:     offering.course.name,
        section:        offering.section,
        semesterName:   offering.semester?.name,
      },
    },
  }).catch(() => {}); // Non-critical audit failure

  // 9. Notify the instructor
  await createNotification({
    userId:  instructor.userId,
    title:   'Teaching Assignment',
    message: `You have been assigned to teach ${offering.course.code} (${offering.course.name}) ` +
             `Section ${offering.section} for ${offering.semester.name}.`,
    type:    'INFO',
  }).catch(() => {});

  return {
    success: true,
    message: `Assigned ${instructor.user.fullName} to ${offering.course.code} Section ${offering.section}.`,
    offering: updated,
  };
}

export async function unassignInstructorFromOffering(userId: string, offeringId: string) {
  const hod = await resolveHoD(userId);
  const deptIds = await resolveDeptIds(hod);
  
  // Verify offering belongs to HOD's department and fetch full details for audit
  const offering = await prisma.courseOffering.findUnique({
    where: { id: offeringId },
    include: {
      course: { select: { departmentId: true, code: true, name: true } },
      semester: { select: { id: true, name: true, isClosed: true } },
      instructor: {
        include: { user: { select: { fullName: true } } },
      },
    },
  });
  
  if (!offering) throw new Error('Course offering not found.');
  if (!deptIds.includes(offering.course.departmentId)) {
    throw new Error('Not authorized: this course offering does not belong to your department.');
  }

  // Check if academic period is closed
  if (offering.semester?.isClosed) {
    throw new Error(`Cannot unassign instructors: academic period "${offering.semester.name}" is closed.`);
  }

  const previousInstructorName = offering.instructor?.user.fullName;
  const previousInstructorId = offering.instructorId;

  await prisma.courseOffering.update({
    where: { id: offeringId },
    data: {
      instructorId: null,
      status:       'SCHEDULED',
    },
  });

  // Create audit log entry
  if (previousInstructorId) {
    await prisma.departmentHeadAuditLog.create({
      data: {
        userId:     userId,
        action:     DepartmentHeadAction.OFFERING_INSTRUCTOR_UNASSIGNED,
        entityType: 'CourseOffering',
        entityId:   offeringId,
        description: `Unassigned instructor ${previousInstructorName} from ${offering.course.code} Section ${offering.section}`,
        metadata: {
          hodId:                  hod.id,
          previousInstructorId:   previousInstructorId,
          previousInstructorName: previousInstructorName,
          courseCode:             offering.course.code,
          courseName:             offering.course.name,
          section:                offering.section,
          semesterName:           offering.semester?.name,
        },
      },
    }).catch(() => {}); // Non-critical audit failure
  }

  return { success: true, message: 'Instructor unassigned successfully.' };
}

// ─────────────────────────────────────────────────────────────────────────────
// ACADEMIC MONITORING
// ─────────────────────────────────────────────────────────────────────────────

export async function getAcademicMonitoring(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptId  = hod.departmentId;
  const deptIds = await resolveDeptIds(hod);

  const progTypeFilter = programType ? { programType } : {};

  // 1. Department offerings in current semester (across all branches)
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course:   { departmentId: { in: deptIds } },
      semester: { isCurrent: true },
      ...progTypeFilter,
    },
    include: {
      course:     { select: { code: true, name: true } },
      instructor: { select: { user: { select: { fullName: true } } } },
      _count:     { select: { enrollments: true, classSessions: true } },
    },
  });

  // 2. Attendance Summary (filtered by programType if specified)
  const attendanceAgg = programType
    ? await prisma.$queryRaw<{ total: bigint; present: bigint; absent: bigint; late: bigint }[]>`
        SELECT
          COUNT(ar.id) AS total,
          SUM(CASE WHEN ar.status = 'PRESENT' THEN 1 ELSE 0 END) AS present,
          SUM(CASE WHEN ar.status = 'ABSENT' THEN 1 ELSE 0 END)  AS absent,
          SUM(CASE WHEN ar.status = 'LATE' THEN 1 ELSE 0 END)    AS late
        FROM "AttendanceRecord" ar
        INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
        INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
        INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
        INNER JOIN "Course" c ON c.id = co."courseId"
        INNER JOIN "StudentRecord" sr ON sr.id = ar."studentRecordId"
        WHERE c."departmentId" = ANY(${deptIds})
          AND sr."programType" = ${programType}::"ProgramType"
      `
    : await prisma.$queryRaw<{ total: bigint; present: bigint; absent: bigint; late: bigint }[]>`
        SELECT
          COUNT(ar.id) AS total,
          SUM(CASE WHEN ar.status = 'PRESENT' THEN 1 ELSE 0 END) AS present,
          SUM(CASE WHEN ar.status = 'ABSENT' THEN 1 ELSE 0 END)  AS absent,
          SUM(CASE WHEN ar.status = 'LATE' THEN 1 ELSE 0 END)    AS late
        FROM "AttendanceRecord" ar
        INNER JOIN "AttendanceSession" ats ON ats.id = ar."attendanceSessionId"
        INNER JOIN "ClassSession" cs ON cs.id = ats."classSessionId"
        INNER JOIN "CourseOffering" co ON co.id = cs."courseOfferingId"
        INNER JOIN "Course" c ON c.id = co."courseId"
        WHERE c."departmentId" = ANY(${deptIds})
      `;
  const attTotal   = Number(attendanceAgg[0]?.total ?? 0);
  const attPresent = Number(attendanceAgg[0]?.present ?? 0);
  const attLate    = Number(attendanceAgg[0]?.late ?? 0);
  const attAbsent  = Number(attendanceAgg[0]?.absent ?? 0);
  const attendanceRate = attTotal > 0 ? Math.round(((attPresent + attLate) / attTotal) * 1000) / 10 : 0;

  // 3. Exam & Grade Submission Progress (midExamMarks / finalExamMarks recorded in CourseGrade)
  const grades = await prisma.courseGrade.findMany({
    where: {
      enrollment: {
        courseOffering: {
          course: { departmentId: { in: deptIds } },
          semester: { isCurrent: true },
        },
      },
    },
    select: {
      midExamMarks:   true,
      finalExamMarks: true,
      finalMark:      true,
      status:         true,
    },
  });

  const totalEnrollmentsExam = grades.length;
  const midRecorded   = grades.filter((g) => g.midExamMarks !== null).length;
  const finalRecorded = grades.filter((g) => g.finalExamMarks !== null).length;
  const finalized     = grades.filter((g) => g.status === 'PUBLISHED' || g.status === 'SUBMITTED').length;

  // 4. Upcoming Academic / Exam Calendar Events
  const upcomingEvents = await prisma.academicCalendarEvent.findMany({
    where: {
      startDate: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    orderBy: { startDate: 'asc' },
    take:    5,
    select:  { id: true, title: true, eventType: true, startDate: true, endDate: true },
  });

  const byCourseAttendance = offerings.map((o) => ({
    courseCode:   o.course.code,
    courseName:   o.course.name,
    sessionsHeld: o._count.classSessions,
    attendanceRate,
  }));

  const examByCourse = offerings.map((o) => ({
    courseCode:     o.course.code,
    courseName:     o.course.name,
    midSubmitted:   midRecorded,
    finalSubmitted: finalRecorded,
    total:          o._count.enrollments,
  }));

  const courseProgress = offerings.map((o) => ({
    courseCode:       o.course.code,
    courseName:       o.course.name,
    sessionsHeld:     o._count.classSessions,
    expectedSessions: 32,
    progressPct:      Math.min(100, Math.round((o._count.classSessions / 32) * 100)),
  }));

  return {
    activeClassesCount: offerings.length,
    classes: offerings.map((o) => ({
      id:             o.id,
      courseCode:     o.course.code,
      courseName:     o.course.name,
      section:        o.section,
      instructorName: o.instructor?.user.fullName || 'Unassigned',
      enrolled:       o._count.enrollments,
      sessionsHeld:   o._count.classSessions,
    })),
    attendance: {
      totalSessions:    attTotal,
      attendedSessions: attPresent + attLate,
      attendanceRate,
      atRiskStudents:   attAbsent,
      byCourse:         byCourseAttendance,
      totalRecords:     attTotal,
      presentRecords:   attPresent,
      lateRecords:      attLate,
      absentRecords:    attAbsent,
    },
    examProgress: {
      totalGradeRecords:   totalEnrollmentsExam,
      midExamSubmitted:    midRecorded,
      finalExamSubmitted:  finalRecorded,
      midSubmissionRate:   totalEnrollmentsExam > 0 ? Math.round((midRecorded / totalEnrollmentsExam) * 100) : 0,
      finalSubmissionRate: totalEnrollmentsExam > 0 ? Math.round((finalRecorded / totalEnrollmentsExam) * 100) : 0,
      byCourse:            examByCourse,
    },
    examinations: {
      totalStudentsEnrolled: totalEnrollmentsExam,
      midtermRecorded:       midRecorded,
      midtermCompletionRate: totalEnrollmentsExam > 0 ? Math.round((midRecorded / totalEnrollmentsExam) * 100) : 0,
      finalRecorded:         finalRecorded,
      finalCompletionRate:   totalEnrollmentsExam > 0 ? Math.round((finalRecorded / totalEnrollmentsExam) * 100) : 0,
      gradesFinalized:       finalized,
    },
    courseProgress: {
      byCourse: courseProgress,
    },
    upcomingEvents,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ACADEMIC PERFORMANCE
// ─────────────────────────────────────────────────────────────────────────────

export async function getAcademicPerformance(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptId  = hod.departmentId;
  const deptIds = await resolveDeptIds(hod);

  const progTypeFilter = programType ? { programType } : {};

  // 1. Department students GPA stats (across all branches, filtered by programType)
  const students = await prisma.studentRecord.findMany({
    where: { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, ...progTypeFilter },
    select: {
      id:        true,
      studentId: true,
      gpa:       true,
      yearLevel: true,
      user:      { select: { fullName: true, email: true } },
      program:   { select: { id: true, name: true, code: true } },
    },
  });

  const totalStudents = students.length;
  const avgGpa = totalStudents > 0
    ? Math.round((students.reduce((acc, s) => acc + (s.gpa || 0), 0) / totalStudents) * 100) / 100
    : 0;

  // Students requiring academic attention (GPA < 2.0 or failing)
  const atRiskStudents = students
    .filter((s) => s.gpa > 0 && s.gpa < 2.0)
    .map((s) => ({
      studentRecordId: s.id,
      studentId:       s.id,
      studentCode:     s.studentId,
      fullName:        s.user.fullName,
      name:            s.user.fullName,
      email:           s.user.email,
      gpa:             s.gpa,
      yearLevel:       s.yearLevel,
      programName:     s.program.name,
      failingCourses:  0,
      issue:           s.gpa < 1.75 ? 'Academic Warning (Critical)' : 'Academic Warning',
    }));

  const topStudents = students
    .filter((s) => s.gpa >= 3.0)
    .sort((a, b) => (b.gpa || 0) - (a.gpa || 0))
    .slice(0, 10)
    .map((s) => ({
      studentId:    s.id,
      studentCode:  s.studentId,
      fullName:     s.user.fullName,
      gpa:          s.gpa,
      totalCredits: 0,
    }));

  // 2. Grade Distribution across department course grades (all branches)
  const grades = await prisma.courseGrade.findMany({
    where: {
      enrollment: {
        courseOffering: {
          course: { departmentId: { in: deptIds } },
        },
      },
      letterGrade: { not: null },
    },
    select: {
      letterGrade:  true,
      finalMark:    true,
      gradePoints:  true,
      qualityPoints: true,
      enrollment: {
        select: {
          courseOffering: {
            select: {
              course: { select: { id: true, code: true, name: true } },
            },
          },
        },
      },
    },
  });

  const distribution: Record<string, number> = {
    'A+': 0, 'A': 0, 'A-': 0,
    'B+': 0, 'B': 0, 'B-': 0,
    'C+': 0, 'C': 0, 'C-': 0,
    'D':  0, 'F': 0,
  };

  grades.forEach((g) => {
    if (g.letterGrade && distribution[g.letterGrade] !== undefined) {
      distribution[g.letterGrade] += 1;
    }
  });

  const gradeDistributionArray = Object.entries(distribution).map(([grade, count]) => ({
    grade,
    count,
    percentage: grades.length > 0 ? Math.round((count / grades.length) * 1000) / 10 : 0,
  }));

  // 3. Course pass rates
  const courseMap = new Map<string, { code: string; name: string; totalMarks: number; count: number; passCount: number }>();
  grades.forEach((g) => {
    const c = g.enrollment?.courseOffering?.course;
    if (!c) return;
    const existing = courseMap.get(c.id) || { code: c.code, name: c.name, totalMarks: 0, count: 0, passCount: 0 };
    existing.totalMarks += g.finalMark || 0;
    existing.count += 1;
    if (g.letterGrade !== 'F' && (g.finalMark ?? 0) >= 50) {
      existing.passCount += 1;
    }
    courseMap.set(c.id, existing);
  });

  const coursePerformance = Array.from(courseMap.values()).map((c) => ({
    courseCode:    c.code,
    code:          c.code,
    courseName:    c.name,
    name:          c.name,
    totalStudents: c.count,
    totalGrades:   c.count,
    avgScore:      c.count > 0 ? Math.round((c.totalMarks / c.count) * 10) / 10 : 0,
    passRate:      c.count > 0 ? Math.round((c.passCount / c.count) * 100) : 0,
  }));

  // 4. Program GPA breakdown
  const programMap = new Map<string, { name: string; totalGpa: number; count: number }>();
  students.forEach((s) => {
    const pName = s.program?.name || 'General';
    const existing = programMap.get(pName) || { name: pName, totalGpa: 0, count: 0 };
    existing.totalGpa += s.gpa || 0;
    existing.count += 1;
    programMap.set(pName, existing);
  });

  const programPerformance = Array.from(programMap.values()).map((p) => ({
    name:         p.name,
    studentCount: p.count,
    avgGpa:       p.count > 0 ? Math.round((p.totalGpa / p.count) * 100) / 100 : 0,
  }));

  return {
    totalStudents,
    avgGpa,
    gradeDistribution: gradeDistributionArray,
    totalGradesRecorded: grades.length,
    coursePerformance,
    programPerformance,
    atRiskStudents,
    topStudents,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DEPARTMENT REPORTS
// ─────────────────────────────────────────────────────────────────────────────

export async function getDepartmentReports(userId: string, programType?: 'TVET' | 'SHORT_PROGRAM') {
  const hod = await resolveHoD(userId);
  const deptId  = hod.departmentId;
  const deptIds = await resolveDeptIds(hod);
  const progTypeFilter = programType ? { programType } : {};

  const [
    dept,
    studentsByYear,
    studentsByProgram,
    offerings,
    instructors,
  ] = await Promise.all([
    prisma.department.findUnique({
      where:  { id: deptId },
      select: { id: true, name: true, code: true, programType: true },
    }),
    prisma.studentRecord.groupBy({
      by:      ['yearLevel'],
      where:   { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, ...progTypeFilter },
      _count:  { id: true },
      orderBy: { yearLevel: 'asc' },
    }),
    prisma.studentRecord.groupBy({
      by:     ['programId'],
      where:  { departmentId: { in: deptIds }, status: StudentStatus.ACTIVE, ...progTypeFilter },
      _count: { id: true },
    }),
    prisma.courseOffering.findMany({
      where: {
        course:   { departmentId: { in: deptIds } },
        semester: { isCurrent: true },
        ...progTypeFilter,
      },
      include: {
        course:     { select: { code: true, name: true, creditHours: true, ects: true } },
        instructor: { select: { user: { select: { fullName: true } } } },
        _count:     { select: { enrollments: true } },
      },
    }),
    prisma.instructorRecord.findMany({
      where: {
        departmentId: { in: deptIds },
        isActive: true,
        ...(programType ? {
          OR: [
            { department: { programType } },
            { offerings: { some: { programType } } },
          ],
        } : {}),
      },
      include: {
        user: { select: { fullName: true, email: true } },
        _count: {
          select: {
            offerings: {
              where: {
                semester: { isCurrent: true },
                ...progTypeFilter,
              },
            },
          },
        },
      },
    }),
  ]);

  // Map program names
  const programs = await prisma.program.findMany({
    where:  { departmentId: { in: deptIds }, ...(programType ? { department: { programType } } : {}) },
    select: { id: true, name: true, code: true },
  });
  const pMap = new Map(programs.map((p) => [p.id, p.name]));

  const programEnrollmentReport = studentsByProgram.map((sbp) => ({
    programName: pMap.get(sbp.programId) || 'Unknown Program',
    count:       sbp._count.id,
  }));

  const yearEnrollmentReport = studentsByYear.map((sby) => ({
    yearLevel: `Year ${sby.yearLevel}`,
    count:     sby._count.id,
  }));

  const workloadReport = instructors.map((inst) => ({
    instructorName: inst.user.fullName,
    email:          inst.user.email,
    title:          inst.title,
    sectionsTaught: inst._count.offerings,
  }));

  const classesReport = offerings.map((o) => ({
    courseCode:     o.course.code,
    courseName:     o.course.name,
    section:        o.section,
    capacity:       o.capacity,
    enrolled:       o._count.enrollments,
    utilizationPct: o.capacity > 0 ? Math.round((o._count.enrollments / o.capacity) * 100) : 0,
    instructorName: o.instructor?.user.fullName || 'Unassigned',
  }));

  return {
    department:              dept,
    yearEnrollmentReport,
    programEnrollmentReport,
    workloadReport,
    classesReport,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// MULTI-ROLE: HOD SELF-ASSIGN AS INSTRUCTOR
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Allows the HOD to assign the Instructor role to themselves.
 * Creates or reactivates an InstructorRecord in their own department.
 * Adds INSTRUCTOR to user.roles without replacing DEPARTMENT_HEAD.
 */
export async function selfAssignInstructor(userId: string) {
  const hod = await resolveHoD(userId);

  // Check if instructor record already exists
  const existing = await prisma.instructorRecord.findUnique({
    where: { userId },
    select: { id: true, isActive: true },
  });

  let instructorRecord;

  if (existing) {
    if (existing.isActive) {
      throw new Error('You already have an active Instructor role in this department.');
    }
    // Reactivate
    instructorRecord = await prisma.instructorRecord.update({
      where: { id: existing.id },
      data:  { isActive: true },
      select: { id: true, employeeId: true, departmentId: true, isActive: true },
    });
  } else {
    // Create new InstructorRecord
    instructorRecord = await prisma.instructorRecord.create({
      data: {
        userId,
        employeeId:   hod.employeeId,
        departmentId: hod.departmentId,
        title:        hod.title ?? 'Department Head & Instructor',
        isActive:     true,
      },
      select: { id: true, employeeId: true, departmentId: true, isActive: true },
    });
  }

  // Add INSTRUCTOR to user.roles array (addToSet pattern)
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { roles: true },
  });
  const currentRoles: Role[] = user?.roles ?? [];
  if (!currentRoles.includes(Role.INSTRUCTOR)) {
    await prisma.user.update({
      where: { id: userId },
      data:  { roles: [...currentRoles, Role.INSTRUCTOR] },
    });
  }

  // Audit log
  await prisma.departmentHeadAuditLog.create({
    data: {
      userId,
      action:      DepartmentHeadAction.INSTRUCTOR_ROLE_ASSIGNED,
      entityType:  'InstructorRecord',
      entityId:    instructorRecord.id,
      description: 'Department Head self-assigned the Instructor role.',
    },
  });

  return {
    success:          true,
    message:          'You are now also an Instructor in your department. Switch to the Instructor portal to manage your courses.',
    instructorRecord,
  };
}

/**
 * Returns the HOD's current teaching status:
 * whether they have an active InstructorRecord and how many offerings they're assigned to.
 */
export async function getTeachingStatus(userId: string) {
  const hod = await resolveHoD(userId);

  const instructorRecord = await prisma.instructorRecord.findUnique({
    where: { userId },
    select: {
      id:       true,
      isActive: true,
      _count:   { select: { offerings: true } },
    },
  });

  const user = await prisma.user.findUnique({
    where:  { id: userId },
    select: { roles: true, role: true },
  });

  return {
    isInstructor:         !!instructorRecord?.isActive,
    instructorRecordId:   instructorRecord?.id ?? null,
    assignedOfferings:    instructorRecord?._count.offerings ?? 0,
    activeRole:           user?.role,
    availableRoles:       user?.roles ?? [],
    canSelfAssign:        !instructorRecord?.isActive,
  };
}

/**
 * Allows the HOD to assign the Instructor role to another eligible staff member
 * (HREmployee) in their department.
 */
export async function assignStaffInstructor(
  hodUserId: string,
  data: { staffUserId: string; specialization?: string; title?: string }
) {
  const hod = await resolveHoD(hodUserId);
  const deptIds = await resolveDeptIds(hod);

  // Verify the target staff exists in the HOD's department
  const staffHr = await prisma.hREmployee.findUnique({
    where: { userId: data.staffUserId },
    select: { id: true, employeeCode: true, departmentId: true, userId: true },
  });

  if (!staffHr) {
    throw new Error('Staff member not found in the HR system.');
  }
  if (!deptIds.includes(staffHr.departmentId)) {
    throw new Error('Not authorized: this staff member does not belong to your department.');
  }

  // Check they don't already have an active instructor record
  const existing = await prisma.instructorRecord.findUnique({
    where: { userId: data.staffUserId },
    select: { id: true, isActive: true },
  });

  let instructorRecord;
  if (existing) {
    if (existing.isActive) {
      throw new Error('This staff member already has an active Instructor role.');
    }
    instructorRecord = await prisma.instructorRecord.update({
      where: { id: existing.id },
      data:  { isActive: true, specialization: data.specialization, title: data.title ?? 'Instructor' },
      select: { id: true, employeeId: true },
    });
  } else {
    instructorRecord = await prisma.instructorRecord.create({
      data: {
        userId:        data.staffUserId,
        employeeId:    staffHr.employeeCode,
        departmentId:  hod.departmentId,
        title:         data.title ?? 'Instructor',
        specialization: data.specialization,
        isActive:      true,
      },
      select: { id: true, employeeId: true },
    });
  }

  // Add INSTRUCTOR to staff user's roles
  const staffUser = await prisma.user.findUnique({
    where: { id: data.staffUserId },
    select: { roles: true },
  });
  const currentRoles: Role[] = staffUser?.roles ?? [];
  if (!currentRoles.includes(Role.INSTRUCTOR)) {
    await prisma.user.update({
      where: { id: data.staffUserId },
      data:  { roles: [...currentRoles, Role.INSTRUCTOR] },
    });
  }

  // Audit log
  await prisma.departmentHeadAuditLog.create({
    data: {
      userId: hodUserId,
      action:      DepartmentHeadAction.INSTRUCTOR_ROLE_ASSIGNED,
      entityType:  'InstructorRecord',
      entityId:    instructorRecord.id,
      description: `HOD assigned Instructor role to staff member (employeeCode: ${staffHr.employeeCode}).`,
    },
  });

  return {
    success: true,
    message: 'Instructor role assigned successfully.',
    instructorRecord,
  };
}
