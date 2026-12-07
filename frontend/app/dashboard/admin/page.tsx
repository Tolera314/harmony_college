'use client';

import { AdminDailyAttendance } from '@/src/components/attendance/DailyAttendanceViews';
import React, { useState, useEffect } from 'react';
import { AdminNavTab, AdminNotification, AdminProfile as UiAdminProfile, UserRole } from '@/src/types/admin';
import { adminSettingsApi } from '@/src/lib/adminApi';
import { AdminSidebar }        from '@/src/components/admin/AdminSidebar';
import { AdminHeader }         from '@/src/components/admin/AdminHeader';
import { AdminMobileNav }      from '@/src/components/admin/AdminMobileNav';
import { AdminSearchModal }    from '@/src/components/admin/AdminSearchModal';
import { AdminLogoutModal }    from '@/src/components/admin/AdminLogoutModal';
import { ImpersonationBanner } from '@/src/components/admin/ImpersonationBanner';
import { AdminOverviewView }   from '@/src/components/admin/views/AdminOverviewView';
import { AdminUsersView }      from '@/src/components/admin/views/AdminUsersView';
import { AdminStudentsView }   from '@/src/components/admin/views/AdminStudentsView';
import { AdminFacultyView }    from '@/src/components/admin/views/AdminFacultyView';
import { AdminDepartmentsView} from '@/src/components/admin/views/AdminDepartmentsView';
import { AdminProgramsView }   from '@/src/components/admin/views/AdminProgramsView';
import { AdminAdmissionsView } from '@/src/components/admin/views/AdminAdmissionsView';
import { AdminSecurityView }   from '@/src/components/admin/views/AdminSecurityView';
import { AdminBackupView }     from '@/src/components/admin/views/AdminBackupView';
import { AdminPaymentsView }   from '@/src/components/admin/views/AdminPaymentsView';
import { AdminNotificationsView } from '@/src/components/admin/views/AdminNotificationsView';
import { AdminAuditLogsView }  from '@/src/components/admin/views/AdminAuditLogsView';
import { AdminSettingsView }   from '@/src/components/admin/views/AdminSettingsView';
import { AdminSystemConfigView } from '@/src/components/admin/views/AdminSystemConfigView';
import { MessagingView } from '@/src/components/messaging/MessagingView';
import {
  AdminRegistrarView, AdminAttendanceView, AdminFinanceView,
  AdminHRView, AdminDocumentsView, AdminReportsView,
} from '@/src/components/admin/views/AdminGenericViews';
import { ToastContainer, useToast, SessionExpiredOverlay, SkeletonPage } from '@/src/components/ui/States';
import { AnimatePresence, motion } from 'motion/react';
import { useNotifications } from '@/src/hooks/useNotifications';
import { adminNotificationsApi } from '@/src/lib/adminApi';

export default function AdminDashboardPage() {
  const [activeTab,       setRawTab]       = useState<AdminNavTab>('overview');
  const [notifications,   setNotifications] = useState<AdminNotification[]>([]);
  const [searchOpen,      setSearchOpen]    = useState(false);
  const [logoutOpen,      setLogoutOpen]    = useState(false);
  const [tabLoading,      setTabLoading]    = useState(false);
  const [mobileMenuOpen,  setMobileMenuOpen] = useState(false);
  const [programType,     setProgramType]   = useState<'TVET' | 'SHORT_PROGRAM'>('TVET');
  const [impersonating,   setImpersonating] = useState<{
    targetName: string; targetRole: UserRole; startTime: string;
  } | null>(null);

  // Load programType from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('admin_program_type');
    if (saved === 'TVET' || saved === 'SHORT_PROGRAM') {
      setProgramType(saved);
    }
  }, []);

  // Real profile — blank defaults while loading, populated from API
  // UiAdminProfile is the shape AdminSidebar/AdminHeader expect
  const [profile, setProfile] = useState<UiAdminProfile>({
    name:             'Administrator',
    title:            'System Administrator',
    email:            '',
    avatar:           '/logo2.jpg',
    adminId:          '—',
    role:             'Super Admin',
    twoFactorEnabled: false,
    lastLogin:        '—',
    lastLoginIp:      '',
    lastLoginDevice:  '',
  });
  const [callerRole, setCallerRole] = useState('ADMIN');
  const { toast, show: showToast, hide: hideToast } = useToast();

  // Load real profile on mount
  useEffect(() => {
    adminSettingsApi.getProfile()
      .then(p => {
        setProfile({
          name:             p.fullName,
          title:            'System Administrator',
          email:            p.email ?? '',
          avatar:           '/logo2.jpg',
          adminId:          p.id.slice(0, 8).toUpperCase(),
          role:             'Super Admin',
          twoFactorEnabled: false,
          lastLogin:        p.lastLoginAt ? new Date(p.lastLoginAt).toLocaleString() : '—',
          lastLoginIp:      '',
          lastLoginDevice:  '',
        });
        setCallerRole(p.role);
      })
      .catch(() => { /* keep defaults */ });
  }, []);

  const { unreadCount } = useNotifications({
    fetchFn:       () => adminNotificationsApi.list({ page: 1, limit: 20 }),
    markReadFn:    (id) => adminNotificationsApi.markRead(id),
    markAllReadFn: async () => { /* admin marks read one-by-one */ },
  });

  const setActiveTab = (tab: AdminNavTab) => {
    if (tab === activeTab) return;
    setTabLoading(true);
    setTimeout(() => { setRawTab(tab); setTabLoading(false); }, 120);
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);


  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    window.location.href = '/signin';
  };

  const renderView = () => {
    if (tabLoading) return <SkeletonPage />;
    switch (activeTab) {
      case 'overview':      return <AdminOverviewView setActiveTab={setActiveTab} programType={programType} />;
      case 'users':         return <AdminUsersView callerRole={callerRole} programType={programType} />;
      case 'students':      return <AdminStudentsView programType={programType} />;
      case 'faculty':       return <AdminFacultyView programType={programType} />;
      case 'departments':   return <AdminDepartmentsView programType={programType} />;
      case 'programs':      return <AdminProgramsView programType={programType} />;
      case 'admissions':    return <AdminAdmissionsView programType={programType} />;
      case 'registrar':     return <AdminRegistrarView programType={programType} />;
      case 'attendance':    return <AdminDailyAttendance classSessions={<AdminAttendanceView programType={programType} />} />;
      case 'finance':       return <AdminFinanceView programType={programType} />;
      case 'hr':            return <AdminHRView programType={programType} />;
      case 'payments':      return <AdminPaymentsView programType={programType} />;
      case 'documents':     return <AdminDocumentsView programType={programType} />;
      case 'reports':       return <AdminReportsView programType={programType} />;
      case 'audit_logs':    return <AdminAuditLogsView programType={programType} />;
      case 'security':      return <AdminSecurityView programType={programType} />;
      case 'backup':        return <AdminBackupView programType={programType} />;
      case 'system_config': return <AdminSystemConfigView programType={programType} />;
      case 'notifications': return (
        <AdminNotificationsView
          setActiveTab={setActiveTab}
        />
      );
      case 'settings':      return <AdminSettingsView />;
      case 'messages':      return <MessagingView />;
      default:              return null;
    }
  };

  return (
    <>
      <ToastContainer variant={toast.variant} message={toast.message} visible={toast.visible} onDismiss={hideToast} />
      <SessionExpiredOverlay isVisible={false} onSignIn={() => { window.location.href = '/signin'; }} />

      <div className="dashboard-bg" aria-hidden="true" />

      <div className="dashboard-content">
        <div className="flex-1 flex flex-col min-h-screen overflow-y-auto max-w-full lg:pl-64">
          <AdminHeader
            activeTab={activeTab} setActiveTab={setActiveTab} profile={profile}
            notifications={notifications} unreadCount={unreadCount}
            onMarkRead={() => {}} onOpenSearch={() => setSearchOpen(true)}
            academicYear="2024–2025" maintenanceMode={false}
            onMobileMenuToggle={() => setMobileMenuOpen(true)}
          />
          <AdminSidebar
            activeTab={activeTab} setActiveTab={setActiveTab} profile={profile}
            unreadCount={unreadCount} onLogout={() => setLogoutOpen(true)}
            drawerOpen={mobileMenuOpen} onDrawerClose={() => setMobileMenuOpen(false)}
          />
          {impersonating && (
            <ImpersonationBanner
              targetName={impersonating.targetName}
              targetRole={impersonating.targetRole}
              startTime={impersonating.startTime}
              onExit={() => setImpersonating(null)}
            />
          )}

          {/* Program Type Toggle */}
          <div className="px-4 sm:px-5 lg:px-7 pt-6 pb-2">
            <div className="flex items-center gap-3 p-3 rounded-xl bg-(--bg-card) border border-(--border-default) backdrop-blur-sm max-w-fit">
              <span className="text-xs font-mono uppercase tracking-wider text-[#E9C349] font-semibold">Program:</span>
              <button
                onClick={() => {
                  setProgramType('TVET');
                  localStorage.setItem('admin_program_type', 'TVET');
                }}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  programType === 'TVET'
                    ? 'bg-(--brand-gold) text-(--text-inverse) shadow-md'
                    : 'text-zinc-400 hover:text-(--text-primary)'
                }`}
              >
                TVET
              </button>
              <button
                onClick={() => {
                  setProgramType('SHORT_PROGRAM');
                  localStorage.setItem('admin_program_type', 'SHORT_PROGRAM');
                }}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  programType === 'SHORT_PROGRAM'
                    ? 'bg-(--brand-gold) text-(--text-inverse) shadow-md'
                    : 'text-zinc-400 hover:text-(--text-primary)'
                }`}
              >
                Short Program
              </button>
            </div>
          </div>

          <main id="main-content" className={`flex-1 px-4 sm:px-5 lg:px-7 pt-7 pb-24 md:pb-7 ${impersonating ? 'mt-10' : ''}`}>
            <AnimatePresence mode="wait">
              <motion.div key={activeTab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                {renderView()}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
        <AdminMobileNav onMenu={() => setMobileMenuOpen(true)} activeTab={activeTab} setActiveTab={setActiveTab} unreadCount={unreadCount} />
      </div>

      <AdminSearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} onNavigate={tab => { setActiveTab(tab); setSearchOpen(false); }} />
      <AdminLogoutModal isOpen={logoutOpen} onClose={() => setLogoutOpen(false)} onConfirm={handleLogout} />
    </>
  );
}
