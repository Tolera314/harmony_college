'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { DURATION, EASE } from '@/src/lib/motion';
import {
  Users, Search, Download, Eye, UserX, Edit, Plus,
  Phone, Mail, X, BookOpen, GraduationCap, TrendingUp,
  Building2, ChevronDown, ChevronRight, Filter, RefreshCw
} from 'lucide-react';
import { DHPageHeader } from '../dh/DHPageHeader';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { SlidePanel } from '../ui/SlidePanel';
import { ConfirmModal } from '../ui/ConfirmModal';
import { SkeletonTable, EmptyState, ErrorState } from '../ui/States';
import {
  studentsApi, coursesApi, departmentsApi,
  type StudentListItem, type StudentListResponse, type CourseMeta,
  type DepartmentItem, type StudentAcademicRecord,
} from '@/src/lib/registrarApi';
import { AcademicPeriodCourseTable } from '../academic/AcademicPeriodCourseTable';
import { SavePdfButton } from '../ui/SavePdfButton';
import { IdCardDialog, idCardFromStudent } from './IdCardDialog';
import type { IdCardData } from '@/src/utils/pdf/idCardPdf';

const STATUS_BADGE: Record<string, any> = {
  ACTIVE: 'emerald', ON_LEAVE: 'amber', SUSPENDED: 'rose', GRADUATED: 'glass', WITHDRAWN: 'rose',
};
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Active', ON_LEAVE: 'On Leave', SUSPENDED: 'Suspended',
  GRADUATED: 'Graduated', WITHDRAWN: 'Withdrawn',
};

export const RegistrarStudentsView: React.FC<{ programType?: 'TVET' | 'SHORT_PROGRAM' }> = ({ programType = 'TVET' }) => {
  const [data, setData] = useState<StudentListResponse | null>(null);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<string>('ALL'); // 'ALL' or departmentId
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});

  const [selected, setSelected] = useState<StudentListItem & Record<string, any> | null>(null);
  const [academicRecord, setAcademicRecord] = useState<StudentAcademicRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<CourseMeta | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setSF] = useState('');
  const [profileIncompleteFilter, setProfileIncompleteFilter] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [suspendTarget, setSuspendTarget] = useState<StudentListItem | null>(null);
  const [suspendLoading, setSuspendLoading] = useState(false);
  const [idCards, setIdCards] = useState<IdCardData[] | null>(null);

  // Reminder popup state
  const [reminderPopup, setReminderPopup] = useState<{
    isOpen: boolean;
    student: StudentListItem | null;
    loading: boolean;
    success: boolean;
    message: string;
  }>({
    isOpen: false,
    student: null,
    loading: false,
    success: false,
    message: '',
  });

  // Load students & departments filtered strictly by programType
  const load = useCallback(async (q = search, st = statusFilter, incomplete = profileIncompleteFilter) => {
    setLoading(true);
    setError(null);
    try {
      const [studentsRes, deptsRes] = await Promise.all([
        studentsApi.list({ 
          page: 1, 
          limit: 200, 
          search: q, 
          status: st || undefined, 
          programType,
          profileIncomplete: incomplete || undefined 
        }),
        departmentsApi.list(programType),
      ]);
      setData(studentsRes);
      setDepartments(deptsRes);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load student records');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, profileIncompleteFilter, programType]);

  useEffect(() => {
    load();
    coursesApi.getMeta().then(setMeta).catch(() => {});
  }, [programType]);

  const handleSearch = (val: string) => {
    setSearch(val);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => load(val, statusFilter), 350);
  };

  const openDetail = async (student: StudentListItem) => {
    setDetailLoading(true);
    setAcademicRecord(null);
    try {
      const [full, record] = await Promise.all([
        studentsApi.getById(student.id),
        studentsApi.getAcademicRecord(student.id).catch(() => null),
      ]);
      setSelected(full);
      setAcademicRecord(record);
    } catch {
      setSelected(student as any);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSuspend = async () => {
    if (!suspendTarget) return;
    setSuspendLoading(true);
    try {
      await studentsApi.updateStatus(suspendTarget.id, 'SUSPENDED');
      await load(search, statusFilter);
      if (selected?.id === suspendTarget.id) {
        const fresh = await studentsApi.getById(suspendTarget.id);
        setSelected(fresh);
      }
    } catch { /* silently fail */ }
    finally {
      setSuspendLoading(false);
      setSuspendTarget(null);
    }
  };

  const handleReactivate = async (student: StudentListItem) => {
    try {
      await studentsApi.updateStatus(student.id, 'ACTIVE');
      await load(search, statusFilter);
      if (selected?.id === student.id) {
        const fresh = await studentsApi.getById(student.id);
        setSelected(fresh);
      }
    } catch { /* silently fail */ }
  };

  const toggleDeptCollapse = (deptId: string) => {
    setCollapsedDepts(prev => ({ ...prev, [deptId]: !prev[deptId] }));
  };

  const handleSendReminder = async () => {
    if (!reminderPopup.student) return;
    
    setReminderPopup(prev => ({ ...prev, loading: true, message: '', success: false }));
    
    try {
      const response = await studentsApi.sendProfileReminder(reminderPopup.student.id);
      setReminderPopup(prev => ({
        ...prev,
        loading: false,
        success: true,
        message: `Profile completion reminder successfully sent to ${reminderPopup.student?.user.fullName}. The student will receive an in-app notification.`,
      }));
    } catch (err: any) {
      setReminderPopup(prev => ({
        ...prev,
        loading: false,
        success: false,
        message: err.message || 'Failed to send reminder. Please try again.',
      }));
    }
  };

  const closeReminderPopup = () => {
    setReminderPopup({
      isOpen: false,
      student: null,
      loading: false,
      success: false,
      message: '',
    });
  };

  // Group students by Department
  const groupedByDept = useMemo(() => {
    const students = data?.students ?? [];
    const map = new Map<string, { dept: DepartmentItem | { id: string; name: string; code: string }; students: StudentListItem[] }>();

    // Initialize map with all active real departments
    for (const d of departments) {
      if (d.isActive) {
        map.set(d.id, { dept: d, students: [] });
      }
    }

    // Place each student in their department
    for (const s of students) {
      const deptId = s.department?.id;
      if (deptId && map.has(deptId)) {
        map.get(deptId)!.students.push(s);
      } else if (deptId) {
        // Fallback for department not in active list
        map.set(deptId, { dept: s.department, students: [s] });
      } else {
        // Unassigned department
        const unassignedKey = 'UNASSIGNED';
        if (!map.has(unassignedKey)) {
          map.set(unassignedKey, { dept: { id: 'UNASSIGNED', name: 'General Admissions (Department Pending)', code: 'GEN' }, students: [] });
        }
        map.get(unassignedKey)!.students.push(s);
      }
    }

    return Array.from(map.values());
  }, [data, departments]);

  // Display groups based on selected department filter
  const displayedGroups = useMemo(() => {
    if (selectedDeptFilter === 'ALL') return groupedByDept;
    return groupedByDept.filter(g => g.dept.id === selectedDeptFilter);
  }, [groupedByDept, selectedDeptFilter]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...DURATION.medium, ...EASE.out }}
      className="space-y-6 pb-16 font-sans text-(--text-primary)"
    >
      <DHPageHeader
        title="Student Records"
        subtitle={`${data?.total ?? 0} students organized by official Harmony College departments`}
        icon={<Users className="w-5 h-5 text-[#E9C349]" />}
        actions={
          <div className="flex gap-2 flex-wrap">
            <SavePdfButton compact csv label="Save list" build={() => {
              const shown = displayedGroups.flatMap(g => g.students);
              const deptName = selectedDeptFilter === 'ALL' ? null : displayedGroups[0]?.dept.name;
              return {
                filename: 'Student_Records',
                title: 'Student Records',
                subtitle: [deptName && `Department: ${deptName}`, statusFilter && `Status: ${STATUS_LABEL[statusFilter] ?? statusFilter}`, search && `Search: "${search}"`, profileIncompleteFilter && 'Incomplete profiles only', `${shown.length} students`].filter(Boolean).join(' · '),
                headers: ['Student', 'Student ID', 'Email', 'Department', 'Program', 'Year', 'Profile %', 'GPA', 'Credits', 'Status'],
                rows: shown.map(st => [st.user.fullName, st.studentId, st.user.email, st.department?.name, st.program?.name, st.yearLevel, `${(st as any).profileCompletion ?? 0}%`, st.gpa?.toFixed(2), st.totalCredits, STATUS_LABEL[st.status] ?? st.status]),
              };
            }} />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIdCards(displayedGroups.flatMap(g => g.students).map(idCardFromStudent))}
              disabled={!displayedGroups.some(g => g.students.length > 0)}
            >
              ID cards
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Download className="w-4 h-4" />}
              onClick={() => {
                if (!data) return;
                const csv = ['Student ID,Name,Email,Department,Program,Year,Status,GPA']
                  .concat(data.students.map(s =>
                    `${s.studentId},"${s.user.fullName}",${s.user.email},"${s.department?.name ?? ''}","${s.program?.name ?? ''}",${s.yearLevel},${s.status},${s.gpa}`
                  ))
                  .join('\n');
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                a.download = 'students_by_department.csv';
                a.click();
              }}
            >
              Export All
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => load(search, statusFilter)}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Top Department Cards: Summary & Interactive Switcher */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono uppercase tracking-wider text-zinc-400 font-semibold flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-[#E9C349]" /> Filter by Department Card
          </span>
          {selectedDeptFilter !== 'ALL' && (
            <button
              onClick={() => setSelectedDeptFilter('ALL')}
              className="text-xs text-[#E9C349] hover:underline font-semibold"
            >
              Show All Departments
            </button>
          )}
        </div>

        <div className="overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-white/10">
          <div className="flex gap-3 min-w-max">
            {/* "All Departments" Card */}
            <motion.div
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setSelectedDeptFilter('ALL')}
              className={`cursor-pointer w-48 p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                selectedDeptFilter === 'ALL'
                  ? 'bg-gradient-to-br from-(--accent-gold-subtle) to-(--bg-card-solid) border-[#E9C349] shadow-lg'
                  : 'bg-(--bg-card) border-(--border-default) hover:border-(--border-strong) shadow-sm'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                  selectedDeptFilter === 'ALL' ? 'bg-[#E9C349] text-black' : 'bg-(--active-overlay) text-zinc-400'
                }`}>
                  ALL
                </span>
                <Users className="w-4 h-4 text-[#E9C349]" />
              </div>
              <div className="my-2">
                <p className="font-serif font-bold text-sm text-(--text-primary)">All Departments</p>
                <p className="text-[11px] text-zinc-400">Total Enrolled</p>
              </div>
              <span className="text-lg font-mono font-bold text-[#E9C349]">
                {data?.total ?? 0} students
              </span>
            </motion.div>

            {/* Real Department Cards */}
            {groupedByDept.map(({ dept, students }) => {
              const isSelected = selectedDeptFilter === dept.id;
              return (
                <motion.div
                  key={dept.id}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setSelectedDeptFilter(dept.id)}
                  className={`cursor-pointer w-56 p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                    isSelected
                      ? 'bg-gradient-to-br from-(--accent-gold-subtle) to-(--bg-card-solid) border-[#E9C349] shadow-lg'
                      : 'bg-(--bg-card) border-(--border-default) hover:border-(--border-strong) shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                      isSelected ? 'bg-[#E9C349] text-black' : 'bg-(--active-overlay) text-zinc-400'
                    }`}>
                      {dept.code}
                    </span>
                    <Building2 className="w-4 h-4 text-zinc-400" />
                  </div>
                  <div className="my-2">
                    <p className="font-serif font-bold text-sm text-(--text-primary) line-clamp-1" title={dept.name}>
                      {dept.name}
                    </p>
                    <p className="text-[11px] text-zinc-400">Department</p>
                  </div>
                  <span className={`text-base font-mono font-bold ${students.length > 0 ? 'text-[#E9C349]' : 'text-zinc-500'}`}>
                    {students.length} student{students.length === 1 ? '' : 's'}
                  </span>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Search & Status Filters */}
      <div className="flex flex-col sm:flex-row gap-3 pt-2">
        <div className="flex-1">
          <Input
            icon={<Search className="w-4 h-4" />}
            placeholder="Search students by name, student ID, or email..."
            value={search}
            onChange={e => handleSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <select
            value={statusFilter}
            onChange={e => {
              setSF(e.target.value);
              load(search, e.target.value, profileIncompleteFilter);
            }}
            className="px-3 py-2 bg-(--bg-input) border border-(--border-default) rounded-xl text-xs text-zinc-300 focus:outline-none focus:border-[#E9C349]"
          >
            <option value="">All Statuses</option>
            {Object.entries(STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>

          <button
            onClick={() => {
              setProfileIncompleteFilter(!profileIncompleteFilter);
              load(search, statusFilter, !profileIncompleteFilter);
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              profileIncompleteFilter
                ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                : 'bg-(--bg-input) border border-(--border-default) text-zinc-400 hover:text-(--text-primary) hover:bg-(--active-overlay)'
            }`}
            title={profileIncompleteFilter ? 'Showing incomplete profiles only' : 'Show incomplete profiles only'}
          >
            <Filter className="w-3.5 h-3.5" />
            {profileIncompleteFilter ? 'Incomplete Only' : 'All Profiles'}
          </button>
        </div>
      </div>

      {/* Main Content: Department Cards → Students List */}
      {loading ? (
        <SkeletonTable />
      ) : error ? (
        <ErrorState variant="network" onRetry={() => load()} description={error} />
      ) : displayedGroups.length === 0 ? (
        <EmptyState variant="students" compact />
      ) : (
        <div className="space-y-6">
          {displayedGroups.map(({ dept, students }) => {
            const isCollapsed = collapsedDepts[dept.id] ?? false;

            return (
              <div
                key={dept.id}
                className="rounded-2xl border border-(--border-default) bg-(--bg-card) backdrop-blur-md overflow-hidden transition-all shadow-md"
              >
                {/* Department Header Card Bar */}
                <div
                  onClick={() => toggleDeptCollapse(dept.id)}
                  className="px-5 py-4 bg-gradient-to-r from-(--hover-overlay) to-transparent border-b border-(--border-default) flex items-center justify-between cursor-pointer hover:bg-(--active-overlay) transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#E9C349]/15 border border-[#E9C349]/30 flex items-center justify-center text-[#E9C349] font-mono font-bold text-sm shrink-0">
                      {dept.code}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-serif text-base font-bold text-(--text-primary)">
                          {dept.name}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full bg-[#E9C349]/20 border border-[#E9C349]/30 text-[#E9C349] font-mono text-[11px] font-bold">
                          {students.length} student{students.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Students officially aligned to {dept.name}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-zinc-400">
                    <span className="text-xs font-mono hidden sm:inline">
                      {isCollapsed ? 'Expand' : 'Collapse'}
                    </span>
                    {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </div>

                {/* Department Students Table */}
                {!isCollapsed && (
                  <div>
                    {students.length === 0 ? (
                      <div className="py-8 px-4 text-center text-xs text-zinc-400">
                        <Users className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
                        <p className="font-medium text-zinc-300">No students currently registered in {dept.name}.</p>
                        <p className="text-[11px] text-zinc-500 mt-1">When students choose this department, they will immediately appear here.</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs min-w-[800px]">
                          <thead className="bg-(--bg-surface) border-b border-(--border-subtle) text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                            <tr>
                              <th className="px-4 py-3">Student</th>
                              <th className="px-4 py-3">Student ID</th>
                              <th className="px-4 py-3">Program / Major</th>
                              <th className="px-4 py-3">Year</th>
                              <th className="px-4 py-3">Profile</th>
                              <th className="px-4 py-3">GPA</th>
                              <th className="px-4 py-3">Credits</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-(--border-subtle)">
                            {students.map(student => {
                              const profileCompletion = (student as any).profileCompletion ?? 0;
                              const isIncomplete = profileCompletion < 100;
                              return (
                              <tr key={student.id} className="hover:bg-(--hover-overlay) transition-colors">
                                <td className="px-4 py-3.5">
                                  <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-full bg-[#E9C349]/20 border border-[#E9C349]/40 flex items-center justify-center font-serif font-bold text-xs text-[#E9C349] shrink-0">
                                      {student.user.fullName[0]}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-semibold text-(--text-primary) text-xs truncate">{student.user.fullName}</p>
                                      <p className="text-[10px] text-zinc-400 font-mono truncate">{student.user.email}</p>
                                    </div>
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 font-mono text-xs text-zinc-300">
                                  {student.studentId}
                                </td>

                                <td className="px-4 py-3.5 text-xs text-zinc-300 truncate max-w-[180px]">
                                  <div className="flex flex-col">
                                    <span className="truncate">{student.program?.name || 'Academic Program'}</span>
                                    {((student as any).shortProgramDuration || student.user.studentProfile?.shortProgramDuration) && (
                                      <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 w-fit">
                                        ⏱ {(student as any).shortProgramDuration || student.user.studentProfile?.shortProgramDuration}
                                      </span>
                                    )}
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 text-xs text-zinc-400 font-mono">
                                  Year {student.yearLevel}
                                </td>

                                <td className="px-4 py-3.5">
                                  <div className="flex flex-col gap-1">
                                    <div className="flex items-center gap-2">
                                      <div className="flex-1 h-1.5 rounded-full overflow-hidden bg-(--active-overlay)">
                                        <div 
                                          className={`h-full transition-all ${isIncomplete ? 'bg-amber-500' : 'bg-emerald-500'}`}
                                          style={{ width: `${profileCompletion}%` }}
                                        />
                                      </div>
                                      <span className={`font-mono text-xs font-bold ${isIncomplete ? 'text-amber-400' : 'text-emerald-400'}`}>
                                        {profileCompletion}%
                                      </span>
                                    </div>
                                    {isIncomplete && (
                                      <span className="text-[9px] text-amber-400/80 font-sans">Incomplete</span>
                                    )}
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 font-mono text-xs font-semibold text-(--text-primary)">
                                  {student.gpa.toFixed(2)}
                                </td>

                                <td className="px-4 py-3.5 font-mono text-xs text-zinc-400">
                                  {student.totalCredits} cr
                                </td>

                                <td className="px-4 py-3.5">
                                  <Badge variant={STATUS_BADGE[student.status] ?? 'glass'}>
                                    {STATUS_LABEL[student.status] ?? student.status}
                                  </Badge>
                                </td>

                                <td className="px-4 py-3.5 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setIdCards([idCardFromStudent(student)]); }}
                                      className="px-2 py-1 rounded-lg bg-(--hover-overlay) border border-(--border-default) text-(--text-secondary) hover:text-(--brand-gold) transition-colors text-xs font-semibold"
                                      title="Preview and print this student's ID card"
                                    >
                                      ID card
                                    </button>
                                    {isIncomplete && (
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setReminderPopup({
                                            isOpen: true,
                                            student: student,
                                            loading: false,
                                            success: false,
                                            message: '',
                                          });
                                        }}
                                        className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 transition-colors text-xs font-semibold"
                                        title="Send profile completion reminder"
                                      >
                                        Send Reminder
                                      </button>
                                    )}
                                    <button
                                      onClick={() => openDetail(student)}
                                      className="p-1.5 rounded-lg hover:bg-(--active-overlay) text-zinc-400 hover:text-(--text-primary) transition-colors"
                                      title="View Student Record"
                                    >
                                      <Eye className="w-4 h-4" />
                                    </button>
                                    {student.status === 'ACTIVE' && (
                                      <button
                                        onClick={() => setSuspendTarget(student)}
                                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 transition-colors"
                                        title="Suspend Student"
                                      >
                                        <UserX className="w-4 h-4" />
                                      </button>
                                    )}
                                    {student.status === 'SUSPENDED' && (
                                      <button
                                        onClick={() => handleReactivate(student)}
                                        className="p-1.5 rounded-lg hover:bg-emerald-500/20 text-zinc-400 hover:text-emerald-400 transition-colors"
                                        title="Reactivate Student"
                                      >
                                        <Users className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Student Detail SlidePanel */}
      <SlidePanel
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.user?.fullName ?? 'Student Profile'}
        subtitle="Institutional Academic & Demographic Record"
        width="max-w-4xl"
      >
        {selected && (
          <div className="space-y-6 text-sm font-sans">
            {/* Student Header */}
            <div className="flex items-center gap-4 border-b border-(--border-default) pb-4">
              <div className="w-16 h-16 rounded-2xl bg-[#E9C349]/20 border-2 border-[#E9C349]/40 flex items-center justify-center font-serif font-bold text-2xl text-[#E9C349]">
                {selected.user.fullName[0]}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-sans text-lg font-bold text-(--text-primary) truncate">{selected.user.fullName}</p>
                <p className="font-mono text-xs text-zinc-400">{selected.studentId}</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <Badge variant={STATUS_BADGE[selected.status] ?? 'glass'}>
                    {STATUS_LABEL[selected.status] ?? selected.status}
                  </Badge>
                  <span className="px-2 py-0.5 rounded-md bg-(--active-overlay) text-xs font-mono text-zinc-300">
                    {selected.department?.name}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-xs font-mono">
                    {selected.program?.name}
                  </span>
                </div>
              </div>
            </div>

            {/* Academic Information & Contact grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-(--bg-input) border border-(--border-default) space-y-2.5">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#E9C349] font-bold">Academic Alignment</h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-zinc-500 block">Department</span>
                    <span className="font-semibold text-(--text-primary)">{selected.department?.name ?? '—'}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">Current Year</span>
                    <span className="font-semibold text-(--text-primary)">Year {selected.yearLevel}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">Program Type</span>
                    <span className="font-semibold text-(--text-primary)">{programType}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">Official CGPA</span>
                    <span className="font-mono font-bold text-[#E9C349] text-sm">
                      {academicRecord?.cumulative?.cgpa != null
                        ? academicRecord.cumulative.cgpa.toFixed(2)
                        : selected.gpa?.toFixed(2) ?? '0.00'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-(--bg-input) border border-(--border-default) space-y-2.5">
                <h4 className="text-xs font-mono uppercase tracking-wider text-zinc-400 font-bold">Contact Details</h4>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="font-mono text-(--text-primary) truncate">{selected.user.email}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="font-mono text-(--text-primary)">{selected.user.phone || '—'}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Official Academic Breakdown by Year & Semester */}
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between border-b border-(--border-default) pb-2">
                <div>
                  <h3 className="font-serif text-base font-bold text-(--text-primary) flex items-center gap-2">
                    <GraduationCap className="w-5 h-5 text-[#E9C349]" /> Official Academic Record
                  </h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                    Grading, ECTS weighting (Quality Point = Grade Point × ECTS), Semester GPAs, and Cumulative CGPA
                  </p>
                </div>
              </div>

              {detailLoading ? (
                <div className="p-8 text-center text-xs font-mono text-zinc-400">Loading academic record...</div>
              ) : !academicRecord || !academicRecord.semesters || academicRecord.semesters.length === 0 ? (
                <div className="p-6 rounded-xl bg-(--bg-surface) border border-(--border-default) text-center text-xs text-zinc-400 font-sans">
                  No graded course enrollments recorded yet for this student.
                </div>
              ) : (
                <div className="space-y-6">
                  {academicRecord.semesters.map((sem, sIdx) => (
                    <div
                      key={sem.semesterId || sIdx}
                      className="rounded-xl border border-(--border-default) bg-(--bg-input) overflow-hidden"
                    >
                      {/* Semester Header */}
                      <div className="px-4 py-3 bg-(--hover-overlay) border-b border-(--border-default) flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <BookOpen className="w-4 h-4 text-[#E9C349]" />
                          <span className="font-semibold text-(--text-primary) text-xs">
                            {sem.academicYear} · {sem.semesterName}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-(--active-overlay) text-zinc-300">
                            Year {sem.yearLevel}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs font-mono">
                          <span className="text-zinc-400">
                            ECTS: <strong className="text-(--text-primary)">{sem.totalEcts}</strong>
                          </span>
                          <span className="text-zinc-400">
                            QP: <strong className="text-(--text-primary)">{sem.totalQualityPoints.toFixed(2)}</strong>
                          </span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#E9C349]/15 border border-[#E9C349]/30 text-[#E9C349] font-bold">
                            GPA: {sem.semesterGpa.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* 8-Column Course Table & 4-Column Summary */}
                      <div className="p-4">
                        <AcademicPeriodCourseTable
                          term={sem as any}
                          isShortProgram={programType === 'SHORT_PROGRAM' || sem.programType === 'SHORT_PROGRAM'}
                          isPortalOpen={true}
                        />
                      </div>
                    </div>
                  ))}

                  {/* Cumulative Summary Card */}
                  <div className="p-5 rounded-2xl bg-gradient-to-r from-[#E9C349]/15 via-[#E9C349]/5 to-transparent border border-[#E9C349]/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[11px] font-mono uppercase tracking-wider text-[#E9C349] font-bold">
                          Academic Summary (Cumulative)
                        </p>
                        <p className="text-xs text-zinc-300 mt-0.5">
                          Calculated across all completed courses (Cumulative QP ÷ Cumulative ECTS)
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-mono text-zinc-400 block uppercase">Official CGPA</span>
                        <span className="font-serif text-3xl font-extrabold text-[#E9C349]">
                          {academicRecord.cumulative.cgpa.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-(--border-default) text-xs font-mono">
                      <div>
                        <span className="text-zinc-500 block text-[10px]">Total Courses</span>
                        <span className="font-bold text-(--text-primary) text-sm">{academicRecord.cumulative.totalCourses}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block text-[10px]">Total Credit Hours</span>
                        <span className="font-bold text-(--text-primary) text-sm">{academicRecord.cumulative.totalCreditHours}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block text-[10px]">Total ECTS</span>
                        <span className="font-bold text-(--text-primary) text-sm">{academicRecord.cumulative.totalEcts}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block text-[10px]">Total Quality Points</span>
                        <span className="font-bold text-purple-300 text-sm">{academicRecord.cumulative.totalQualityPoints.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </SlidePanel>

      {/* Suspend Confirmation Modal */}
      <ConfirmModal
        isOpen={!!suspendTarget}
        title="Suspend Student"
        message={`Are you sure you want to suspend student ${suspendTarget?.user?.fullName} (${suspendTarget?.studentId})?`}
        confirmLabel="Suspend Student"
        variant="danger"
        onConfirm={handleSuspend}
        onClose={() => setSuspendTarget(null)}
      />

      {/* Send Reminder Popup Modal */}
      <AnimatePresence>
        {reminderPopup.isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeReminderPopup}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ ...DURATION.fast, ...EASE.out }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md z-50"
            >
              <div className="bg-(--bg-modal) border border-(--border-strong) rounded-2xl shadow-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-(--border-default) bg-gradient-to-br from-amber-500/10 to-transparent">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center">
                        <svg className="w-5 h-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                        </svg>
                      </div>
                      <div>
                        <h3 className="font-serif text-base font-bold text-(--text-primary)">Send Profile Reminder</h3>
                        <p className="text-xs text-zinc-400 mt-0.5">Notify student to complete their profile</p>
                      </div>
                    </div>
                    <button onClick={closeReminderPopup} className="p-1.5 rounded-lg hover:bg-(--active-overlay) text-zinc-400 hover:text-(--text-primary) transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="px-6 py-5 space-y-4">
                  {reminderPopup.student && (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-(--hover-overlay) border border-(--border-default)">
                      <div className="w-12 h-12 rounded-xl bg-[#E9C349]/20 border border-[#E9C349]/40 flex items-center justify-center font-serif font-bold text-lg text-[#E9C349] shrink-0">
                        {reminderPopup.student.user.fullName[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-(--text-primary) text-sm truncate">{reminderPopup.student.user.fullName}</p>
                        <p className="text-xs text-zinc-400 font-mono truncate">{reminderPopup.student.studentId}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full overflow-hidden bg-(--active-overlay)">
                            <div className="h-full bg-amber-500 transition-all" style={{ width: `${(reminderPopup.student as any).profileCompletion || 0}%` }} />
                          </div>
                          <span className="font-mono text-xs font-bold text-amber-400">{(reminderPopup.student as any).profileCompletion || 0}%</span>
                        </div>
                      </div>
                    </div>
                  )}
                  {!reminderPopup.message && !reminderPopup.loading && (
                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30">
                      <p className="text-sm text-amber-200 leading-relaxed">
                        This will send an <strong>in-app notification</strong> to the student, reminding them to complete their profile. 
                        The notification will appear in their dashboard with a direct link to the profile page.
                      </p>
                    </div>
                  )}
                  {reminderPopup.message && (
                    <div className={`p-4 rounded-xl border ${reminderPopup.success ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30'}`}>
                      <div className="flex items-start gap-2.5">
                        {reminderPopup.success ? (
                          <svg className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        ) : (
                          <svg className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        )}
                        <p className={`text-sm leading-relaxed ${reminderPopup.success ? 'text-emerald-200' : 'text-rose-200'}`}>{reminderPopup.message}</p>
                      </div>
                    </div>
                  )}
                </div>
                <div className="px-6 py-4 border-t border-(--border-default) bg-(--hover-overlay) flex justify-end gap-3">
                  <Button variant="secondary" size="sm" onClick={closeReminderPopup} disabled={reminderPopup.loading}>
                    {reminderPopup.success ? 'Close' : 'Cancel'}
                  </Button>
                  {!reminderPopup.success && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleSendReminder}
                      disabled={reminderPopup.loading}
                      icon={reminderPopup.loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : (
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                        </svg>
                      )}
                    >
                      {reminderPopup.loading ? 'Sending...' : 'Send Reminder'}
                    </Button>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
      <IdCardDialog cards={idCards} onClose={() => setIdCards(null)} />
    </motion.div>
  );
};

