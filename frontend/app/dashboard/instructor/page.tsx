'use client';

import { InstructorDailyAttendance } from '@/src/components/attendance/DailyAttendanceViews';
import React, { useState, useEffect, useCallback } from 'react';
import { InstructorNavTab } from '@/src/types/instructor';
import { InSidebar }           from '@/src/components/instructor/InSidebar';
import { InHeader }            from '@/src/components/instructor/InHeader';
import { InMobileNav }         from '@/src/components/instructor/InMobileNav';
import { InSearchModal }       from '@/src/components/instructor/InSearchModal';
import { DHLogoutModal }       from '@/src/components/dh/DHLogoutModal';
import { InOverviewView }      from '@/src/components/instructor/views/InOverviewView';
import { InMyClassesView }     from '@/src/components/instructor/views/InMyClassesView';
import { InScheduleView }      from '@/src/components/instructor/views/InScheduleView';
import { InAttendanceView }    from '@/src/components/instructor/views/InAttendanceView';
import { InStudentsView }      from '@/src/components/instructor/views/InStudentsView';
import { InGradesView }        from '@/src/components/instructor/views/InGradesView';
import { InAssignmentsView }   from '@/src/components/instructor/views/InAssignmentsView';
import { InQuizzesView }       from '@/src/components/instructor/views/InQuizzesView';
import { InReportsView }       from '@/src/components/instructor/views/InReportsView';
import { InNotificationsView } from '@/src/components/instructor/views/InNotificationsView';
import { InAuditLogView }      from '@/src/components/instructor/views/InAuditLogView';
import { InSettingsView }      from '@/src/components/instructor/views/InSettingsView';
import { ToastContainer, useToast, SkeletonPage } from '@/src/components/ui/States';
import { AnimatePresence, motion } from 'motion/react';
import { MessagingView } from '@/src/components/messaging/MessagingView';
import { instructorDashboardApi, instructorNotificationsApi, type DashboardData } from '@/src/lib/instructorApi';
import { useNotifications } from '@/src/hooks/useNotifications';
import { useRoleSwitch } from '@/src/hooks/useRoleSwitch';
import { RoleSwitchOverlay } from '@/src/components/ui/RoleSwitcher';

// ── Fallback profile shape (populated from API) ───────────────────────────────
const EMPTY_PROFILE = {
  name: '…',
  title: '',
  department: '',
  email: '',
  phone: '',
  officeRoom: '',
  avatar: '/logo2.jpg',
  employeeId: '',
  academicYear: '',
  currentSemester: '',
  specialization: '',
};

// Adapter: convert API response to the InstructorProfile shape expected by UI
function toProfile(data: DashboardData) {
  const i = data.instructor;
  return {
    name:            `${i.title ? i.title + ' ' : ''}${i.fullName}`,
    title:           i.title   ?? '',
    department:      i.department.name,
    email:           i.email   ?? '',
    phone:           i.phone   ?? '',
    officeRoom:      '',
    avatar:          '/logo2.jpg',
    employeeId:      i.employeeId,
    academicYear:    '',          // filled dynamically from offerings
    currentSemester: '',          // filled dynamically
    specialization:  i.specialization ?? '',
  };
}

export default function InstructorDashboardPage() {
  const [activeTab,      setRawTab]       = useState<InstructorNavTab>('overview');
  const [tabLoading,     setTabLoading]   = useState(false);
  const [searchOpen,     setSearchOpen]   = useState(false);
  const [logoutOpen,     setLogoutOpen]   = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Real data
  const [dashData,       setDashData]     = useState<DashboardData | null>(null);
  const [dashLoading,    setDashLoading]  = useState(true);
  const [academicProgramType, setAcademicProgramType] = useState<'TVET' | 'SHORT_PROGRAM'>('TVET');

  const { toast, show: showToast, hide: hideToast } = useToast();
  // HOD ⇄ Instructor switching for users who hold both roles
  const roleSwitch = useRoleSwitch();
  useEffect(() => {
    if (roleSwitch.error) { showToast(roleSwitch.error, 'error'); roleSwitch.clearError(); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleSwitch.error]);

  // ── Notifications via unified hook (fetches + real-time socket push) ─────
  const {
    items:       notifications,
    unreadCount,
    markRead:    handleMarkRead,
    markAllRead: handleMarkAllRead,
    reload:      reloadNotifications,
  } = useNotifications({
    fetchFn:       () => instructorNotificationsApi.list({ limit: 50 }),
    markReadFn:    (id) => instructorNotificationsApi.markRead(id),
    markAllReadFn: () => instructorNotificationsApi.markAllRead(),
  });

  // ── Load dashboard data (profile + KPIs) ────────────────────────────────
  const loadDashboard = useCallback(async (pt?: 'TVET' | 'SHORT_PROGRAM') => {
    try {
      const targetPt = pt ?? academicProgramType;
      const data = await instructorDashboardApi.get(targetPt);
      setDashData(data);
      if (data.academicContext) {
        if (data.academicContext.hasShortProgram && !data.academicContext.hasTVET) {
          setAcademicProgramType('SHORT_PROGRAM');
        } else if (data.academicContext.hasTVET && !data.academicContext.hasShortProgram) {
          setAcademicProgramType('TVET');
        }
      }
    } catch (e) {
      // Dashboard load failed — show toast but don't crash
      showToast(e instanceof Error ? e.message : 'Failed to load dashboard', 'error');
    } finally {
      setDashLoading(false);
    }
  }, [academicProgramType]);

  const handleProgramTypeChange = async (pt: 'TVET' | 'SHORT_PROGRAM') => {
    if (pt === academicProgramType) return;
    setAcademicProgramType(pt);
    setDashLoading(true);
    try {
      const data = await instructorDashboardApi.get(pt);
      setDashData(data);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to switch academic context', 'error');
    } finally {
      setDashLoading(false);
    }
  };

  useEffect(() => { loadDashboard(); }, [loadDashboard]);

  // ── Reload full notifications when tab opens ──────────────────────────────
  useEffect(() => {
    if (activeTab === 'notifications') reloadNotifications();
  }, [activeTab, reloadNotifications]);

  // ── Keyboard shortcut Ctrl+K / Cmd+K ────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const setActiveTab = (tab: InstructorNavTab) => {
    if (tab === activeTab) return;
    setTabLoading(true);
    setTimeout(() => { setRawTab(tab); setTabLoading(false); }, 120);
  };
  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    window.location.href = '/signin';
  };

  // ── Derived state ─────────────────────────────────────────────────────────
  const profile = dashData ? toProfile(dashData) : EMPTY_PROFILE;
  // Check if any attendance session is currently OPEN
  const activeSession = dashData?.todaySessions.some(
    s => s.attendanceSessionLifecycle === 'OPEN',
  ) ?? false;
  const pendingGrades = dashData?.kpis.ungradedSubmissions ?? 0;

  const navItemsList: { id: InstructorNavTab; label: string }[] = [
    { id: 'overview',       label: 'Dashboard' },
    { id: 'my_classes',     label: 'My Classes' },
    { id: 'schedule',       label: 'My Schedule' },
    { id: 'attendance',     label: 'Attendance' },
    { id: 'students',       label: 'Students' },
    { id: 'grades',         label: 'Grades' },
    { id: 'assignments',    label: 'Assignments' },
    { id: 'quizzes',        label: 'Quizzes & Exams' },
    { id: 'reports',        label: 'Reports' },
    { id: 'notifications',  label: 'Notifications' },
    { id: 'audit_log',      label: 'Audit Log' },
    { id: 'settings',       label: 'Settings' },
  ];

  // ── Adapt notifications for the header dropdown ───────────────────────────
  const headerNotifications = notifications.map(n => ({
    id:        n.id,
    type:      (n.type?.toLowerCase() ?? 'system') as any,
    title:     n.title,
    message:   n.message,
    timestamp: new Date(n.createdAt).toLocaleString(),
    read:      n.isRead,
    tab:       'notifications' as InstructorNavTab,
  }));

  const renderView = () => {
    if (tabLoading) return <SkeletonPage />;
    switch (activeTab) {
      case 'overview':       return <InOverviewView profile={profile} dashData={dashData} setActiveTab={setActiveTab} programType={academicProgramType} onProgramTypeChange={handleProgramTypeChange} />;
      case 'my_classes':     return <InMyClassesView setActiveTab={setActiveTab} programType={academicProgramType} />;
      case 'schedule':       return <InScheduleView setActiveTab={setActiveTab} programType={academicProgramType} />;
      case 'attendance':     return <InstructorDailyAttendance classSessions={<InAttendanceView programType={academicProgramType} />} />;
      case 'students':       return <InStudentsView programType={academicProgramType} />;
      case 'grades':         return <InGradesView programType={academicProgramType} />;
      case 'assignments':    return <InAssignmentsView programType={academicProgramType} />;
      case 'quizzes':        return <InQuizzesView programType={academicProgramType} />;
      case 'reports':        return <InReportsView programType={academicProgramType} />;
      case 'notifications':  return (
          <InNotificationsView
            notifications={headerNotifications}
            onMarkRead={handleMarkRead}
            onMarkAllRead={handleMarkAllRead}
            setActiveTab={setActiveTab}
          />
        );
      case 'audit_log':      return <InAuditLogView />;
      case 'settings':       return <InSettingsView profile={profile} />;
      case 'messages':       return <MessagingView />;
      default:               return null;
    }
  };

  return (
    <>
      <ToastContainer variant={toast.variant} message={toast.message} visible={toast.visible} onDismiss={hideToast} />
      <RoleSwitchOverlay switching={roleSwitch.switching} />
      <div className="dashboard-bg" aria-hidden="true" />
      <div className="dashboard-content">
        <div className="flex-1 flex flex-col min-h-screen overflow-y-auto max-w-full lg:pl-64">
          <InHeader
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            profile={profile}
            notifications={headerNotifications}
            unreadCount={unreadCount}
            onMarkRead={handleMarkRead}
            onOpenSearch={() => setSearchOpen(true)}
            onMobileMenuToggle={() => setMobileMenuOpen(true)}
            availableRoles={roleSwitch.roles}
            onSwitchRole={roleSwitch.switchTo}
            switchingRole={roleSwitch.switching}
          />
          <InSidebar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            profile={profile}
            unreadCount={unreadCount}
            pendingGrades={pendingGrades}
            activeSession={activeSession}
            onLogout={() => setLogoutOpen(true)}
            drawerOpen={mobileMenuOpen} onDrawerClose={() => setMobileMenuOpen(false)}
          />

          {/* TVET / Short Program Toggle Switch - Always Visible */}
          <div className="px-4 sm:px-6 lg:px-8 pt-4 pb-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              {dashData?.academicContext && (dashData.academicContext.hasTVET && dashData.academicContext.hasShortProgram) ? (
                <>
                  {/* Toggle when instructor has both contexts */}
                  <div className="flex items-center gap-1 p-1 rounded-2xl bg-(--bg-secondary) border border-(--border-default) shadow-sm">
                    <button
                      onClick={() => handleProgramTypeChange('TVET')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                        academicProgramType === 'TVET'
                          ? 'bg-(--brand-gold) text-(--text-inverse) shadow-md'
                          : 'text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay)'
                      }`}
                    >
                      TVET
                    </button>
                    <button
                      onClick={() => handleProgramTypeChange('SHORT_PROGRAM')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                        academicProgramType === 'SHORT_PROGRAM'
                          ? 'bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-md'
                          : 'text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay)'
                      }`}
                    >
                      Short Program
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Badge when instructor has only one context */}
                  <div className="flex items-center gap-1 p-1 rounded-2xl bg-(--bg-secondary) border border-(--border-default) shadow-sm">
                    <div className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[var(--brand-gold)] to-[var(--brand-gold-dark)] text-black shadow-md">
                      {academicProgramType === 'TVET' ? 'TVET' : 'Short Program'}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          <main id="main-content" className="flex-1 px-4 sm:px-6 lg:px-8 pt-2 pb-24 md:pb-8">
            {dashLoading && activeTab === 'overview' ? (
              <SkeletonPage />
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  {renderView()}
                </motion.div>
              </AnimatePresence>
            )}
          </main>
        </div>
        <InMobileNav onMenu={() => setMobileMenuOpen(true)}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          unreadCount={unreadCount}
          pendingGrades={pendingGrades}
          activeSession={activeSession}
        />
      </div>


      <InSearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={tab => { setActiveTab(tab); setSearchOpen(false); }}
      />
      <DHLogoutModal
        isOpen={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleLogout}
      />
    </>
  );
}
