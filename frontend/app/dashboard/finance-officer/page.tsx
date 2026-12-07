'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { FONavTab, FONotification, FOProfile } from '@/src/types/finance';
import { foProfile, foNotifications as initialNotifs, financeStudents } from '@/src/data/financeData';
import { FOSidebar }           from '@/src/components/fo/FOSidebar';
import { FOHeader }            from '@/src/components/fo/FOHeader';
import { FOMobileNav }         from '@/src/components/fo/FOMobileNav';
import { FOSearchModal }       from '@/src/components/fo/FOSearchModal';
import { FOLogoutModal }       from '@/src/components/fo/FOLogoutModal';
import { FOOverviewView }        from '@/src/components/fo/views/FOOverviewView';
import { FOTuitionSetupView }    from '@/src/components/fo/views/FOTuitionSetupView';
import { FOPaymentSubmissionsView } from '@/src/components/fo/views/FOPaymentSubmissionsView';
import { FORegistrationPaymentsView } from '@/src/components/fo/views/FORegistrationPaymentsView';
import { FOPaymentAccountsView } from '@/src/components/fo/views/FOPaymentAccountsView';
import { FOStudentPaymentsView } from '@/src/components/fo/views/FOStudentPaymentsView';
import { FOStaffPaymentsView } from '@/src/components/fo/views/FOStaffPaymentsView';
import { FOReportsView }         from '@/src/components/fo/views/FOReportsView';
import { FONotificationsView }   from '@/src/components/fo/views/FONotificationsView';
import { FOAuditLogView }        from '@/src/components/fo/views/FOAuditLogView';
import { FOSettingsView }        from '@/src/components/fo/views/FOSettingsView';
import { MessagingView }               from '@/src/components/messaging/MessagingView';
import { ToastContainer, useToast, SkeletonPage } from '@/src/components/ui/States';
import { AnimatePresence, motion } from 'motion/react';
import { ToggleLeft, ToggleRight } from 'lucide-react';
import { useRealtimeNotifications } from '@/src/hooks/useRealtimeNotifications';

import { getNotifications, markNotificationRead, markAllNotificationsRead } from '@/src/lib/foApi';

const DEFAULT_FO_PROFILE: FOProfile = {
  name: 'Finance Officer',
  title: 'Finance & Accounts',
  department: 'Finance Office',
  email: 'finance@harmony.edu',
  phone: '',
  officeRoom: 'Finance Hall',
  avatar: '/logo2.jpg',
  employeeId: 'HC-FIN-001',
  academicYear: '2026-2027',
  currentSemester: 'Semester I',
};

export default function FinanceOfficerPage() {
  const [activeTab,          setRawTab]       = useState<FONavTab>('overview');
  const [profile,            setProfile]      = useState<FOProfile>(DEFAULT_FO_PROFILE);
  const [notifications,      setNotifications] = useState<FONotification[]>([]);
  const [searchOpen,         setSearchOpen]    = useState(false);
  const [logoutOpen,         setLogoutOpen]    = useState(false);
  const [tabLoading,         setTabLoading]    = useState(false);
  const [mobileMenuOpen,     setMobileMenuOpen] = useState(false);
  const [overdueCount,       setOverdueCount]  = useState(0);
  const [programType,        setProgramType]   = useState<'TVET' | 'SHORT_PROGRAM'>('TVET');
  const { toast, show: showToast, hide: hideToast } = useToast();

  // Load programType from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('fo_program_type');
    if (saved === 'TVET' || saved === 'SHORT_PROGRAM') {
      setProgramType(saved);
    }
  }, []);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.user) {
          setProfile(p => ({
            ...p,
            name: data.user.fullName || p.name,
            email: data.user.email || p.email,
            phone: data.user.phone || p.phone,
          }));
        }
      })
      .catch(() => {});
  }, []);

  const { unreadCount, playNotificationSound } = useRealtimeNotifications({
    enabled: true,
  });

  // Fetch logged in user profile from auth API
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.authenticated && data.user) {
          setProfile((prev) => ({
            ...prev,
            name: data.user.fullName || prev.name,
            email: data.user.email || prev.email,
            phone: data.user.phone || prev.phone,
            avatar: data.user.avatarUrl || prev.avatar,
            employeeId: data.user.id ? `EMP-FO-${data.user.id.slice(-4).toUpperCase()}` : prev.employeeId,
          }));
        }
      })
      .catch(() => {});
  }, []);

  // Fetch real notifications from database API
  const fetchNotifs = useCallback(async () => {
    try {
      const data = await getNotifications();
      if (data && Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
    } catch {
      // Keep current state fallback
    }
  }, []);

  useEffect(() => {
    fetchNotifs();
  }, [fetchNotifs, activeTab]);

  // Fetch real overdue accounts count from database API
  useEffect(() => {
    fetch('/api/finance-officer/outstanding?limit=100', { credentials: 'include' })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && Array.isArray(data.accounts)) {
          const realOverdue = data.accounts.filter((a: any) => a.outstanding > 0).length;
          setOverdueCount(realOverdue);
        }
      })
      .catch(() => {});
  }, [activeTab]);

  const setActiveTab = (tab: FONavTab) => {
    if (tab === (activeTab as string)) return;
    setTabLoading(true);
    setTimeout(() => { setRawTab(tab as FONavTab); setTabLoading(false); }, 120);
  };


  // Ctrl+K global search shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const handleMarkRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, read: true } : n));
    markNotificationRead(id).catch(() => {});
  }, []);

  const handleMarkAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    markAllNotificationsRead().catch(() => {});
  }, []);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    window.location.href = '/signin';
  };

  const renderView = () => {
    if (tabLoading) return <SkeletonPage />;
    switch (activeTab) {
      case 'overview':            return <FOOverviewView setActiveTab={setActiveTab} programType={programType} profile={profile} />;
      case 'tuition_setup':       return (
        <FOTuitionSetupView
          programType={programType}
          onProgramTypeChange={(pt) => {
            setProgramType(pt);
            localStorage.setItem('fo_program_type', pt);
          }}
        />
      );
      case 'payment_submissions': return <FOPaymentSubmissionsView programType={programType} />;
      case 'registration_payments': return <FORegistrationPaymentsView programType={programType} />;
      case 'payment_accounts':    return <FOPaymentAccountsView />;
      case 'outstanding':      return <FOStudentPaymentsView programType={programType} />;
      case 'staff_payments':   return <FOStaffPaymentsView />;
      case 'reports':          return <FOReportsView programType={programType} />;
      case 'notifications':    return (
        <FONotificationsView
          notifications={notifications}
          onMarkRead={handleMarkRead}
          onMarkAllRead={handleMarkAllRead}
          setActiveTab={setActiveTab}
        />
      );
      case 'audit_log':        return <FOAuditLogView programType={programType} />;
      case 'settings':         return <FOSettingsView />;
      case 'messages':         return <MessagingView />;
      default:                 return null;
    }
  };

  return (
    <>
      <ToastContainer variant={toast.variant} message={toast.message} visible={toast.visible} onDismiss={hideToast} />

      {/* Background — theme-aware: obsidian+gold in dark, warm layered in light */}
      <div className="dashboard-bg" aria-hidden="true" />

      <div className="dashboard-content">

        {/* Main content */}
        <div className="flex-1 flex flex-col min-h-screen overflow-y-auto max-w-full lg:pl-64">
          <FOHeader
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            profile={profile}
            notifications={notifications}
            unreadCount={unreadCount}
            onMarkRead={handleMarkRead}
            onOpenSearch={() => setSearchOpen(true)}
            semesterLabel={profile.currentSemester}
            academicYear={profile.academicYear}
            onMobileMenuToggle={() => setMobileMenuOpen(true)}
          />
          <FOSidebar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            profile={profile}
            unreadCount={unreadCount}
            overdueCount={overdueCount}
            onLogout={() => setLogoutOpen(true)}
            drawerOpen={mobileMenuOpen} onDrawerClose={() => setMobileMenuOpen(false)}
          />

          {/* Program Type Toggle */}
          <div className="sticky top-16 z-30 bg-(--bg-primary)/95 backdrop-blur-xl border-b border-(--border-default) px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1 p-1 rounded-2xl bg-(--bg-secondary) border border-(--border-default) shadow-sm">
                  <button
                    onClick={() => {
                      setProgramType('TVET');
                      localStorage.setItem('fo_program_type', 'TVET');
                    }}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                      programType === 'TVET'
                        ? 'bg-(--brand-gold) text-(--text-inverse) shadow-md'
                        : 'text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay)'
                    }`}
                  >
                    {programType === 'TVET' ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                    TVET Program
                  </button>
                  <button
                    onClick={() => {
                      setProgramType('SHORT_PROGRAM');
                      localStorage.setItem('fo_program_type', 'SHORT_PROGRAM');
                    }}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                      programType === 'SHORT_PROGRAM'
                        ? 'bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-md'
                        : 'text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay)'
                    }`}
                  >
                    {programType === 'SHORT_PROGRAM' ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                    Short Program
                  </button>
                </div>
              </div>
            </div>
          </div>

          <main id="main-content" className="flex-1 px-4 sm:px-6 lg:px-8 pt-8 pb-24 md:pb-8">
            <AnimatePresence mode="wait">
              <motion.div key={activeTab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                {renderView()}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        {/* Mobile bottom nav */}
        <FOMobileNav onMenu={() => setMobileMenuOpen(true)}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          overdueCount={overdueCount}
          unreadCount={unreadCount}
        />
      </div>


      {/* Global modals */}
      <FOSearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={(tab) => { setActiveTab(tab); setSearchOpen(false); }}
      />
      <FOLogoutModal
        isOpen={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleLogout}
      />
    </>
  );
}
