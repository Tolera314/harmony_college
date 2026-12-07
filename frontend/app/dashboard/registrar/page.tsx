'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useRealtimeNotifications } from '@/src/hooks/useRealtimeNotifications';
import { MessagingView } from '@/src/components/messaging/MessagingView';
import {
  ClipboardList, BookOpen, GraduationCap, FileText,
  Users, ShieldAlert, ChevronRight, Calendar, Send,
  ShieldCheck, Grid, LayoutDashboard, Clock, BarChart3,
  Settings, X, LogOut, ToggleLeft, ToggleRight,
  Award, Building2,
} from 'lucide-react';
import { Sidebar, GenericNavItem } from '@/src/components/layout/Sidebar';
import { Header } from '@/src/components/layout/Header';
import { MobileNav, GenericMobileNavItem } from '@/src/components/layout/MobileNav';
import { DHLogoutModal } from '@/src/components/dh/DHLogoutModal';
import { ToastContainer, useToast, SkeletonPage } from '@/src/components/ui/States';
import { NotificationsView } from '@/src/components/NotificationsView';
import dynamic from 'next/dynamic';
import { settingsApi, notificationsApi, registrarNotifApi, type RegistrarProfile, type RegistrarNotification } from '@/src/lib/registrarApi';

import { DashboardOverview } from '@/src/components/registrar/DashboardOverview';

const RegistrarStudentsView  = dynamic(() => import('@/src/components/registrar/RegistrarStudentsView').then(m => m.RegistrarStudentsView), { ssr: false });
const StudentGradesView      = dynamic(() => import('@/src/components/registrar/StudentGradesView').then(m => m.StudentGradesView), { ssr: false });

const RegistrarOnboardingsView = dynamic(() => import('@/src/components/registrar/RegistrarOnboardingsView').then(m => m.RegistrarOnboardingsView), { ssr: false });
const AdmissionsManagement   = dynamic(() => import('@/src/components/registrar/AdmissionsManagement').then(m => m.AdmissionsManagement), { ssr: false });
const CourseCatalog          = dynamic(() => import('@/src/components/registrar/CourseCatalog').then(m => m.CourseCatalog), { ssr: false });
const CourseOfferings        = dynamic(() => import('@/src/components/registrar/CourseOfferings').then(m => m.CourseOfferings), { ssr: false });
const ClassTimetable         = dynamic(() => import('@/src/components/registrar/ClassTimetable').then(m => m.ClassTimetable), { ssr: false });
const EnrollmentManagement   = dynamic(() => import('@/src/components/registrar/EnrollmentManagement').then(m => m.EnrollmentManagement), { ssr: false });
const TranscriptServices     = dynamic(() => import('@/src/components/registrar/TranscriptServices').then(m => m.TranscriptServices), { ssr: false });
const GraduationAuditing     = dynamic(() => import('@/src/components/registrar/GraduationAuditing').then(m => m.GraduationAuditing), { ssr: false });
const DigitalCertificates    = dynamic(() => import('@/src/components/registrar/DigitalCertificates').then(m => m.DigitalCertificates), { ssr: false });
const InteractiveReports     = dynamic(() => import('@/src/components/registrar/InteractiveReports').then(m => m.InteractiveReports), { ssr: false });
const AuditLogsTimeline      = dynamic(() => import('@/src/components/registrar/AuditLogsTimeline').then(m => m.AuditLogsTimeline), { ssr: false });
const RegistrarSettings          = dynamic(() => import('@/src/components/registrar/RegistrarSettings').then(m => m.RegistrarSettings), { ssr: false });
const RegistrarDepartmentsView   = dynamic(() => import('@/src/components/registrar/RegistrarDepartmentsView').then(m => m.RegistrarDepartmentsView), { ssr: false });
const AcademicPeriodsView        = dynamic(() => import('@/src/components/registrar/AcademicPeriodsView').then(m => m.AcademicPeriodsView), { ssr: false });

// ─────────────────────────────────────────────────────────────────────────────

type RegistrarTab =
  | 'dashboard' | 'departments' | 'academic_periods' | 'students' | 'student_grades' | 'onboardings' | 'admissions' | 'enrollments' | 'catalog' | 'offerings'
  | 'timetable' | 'registration' | 'transcripts' | 'graduation' | 'certificates'
  | 'reports' | 'audit_logs' | 'notifications' | 'settings' | 'messages';

interface MenuItem { id: RegistrarTab; label: string; icon: React.ComponentType<any> }

const MENU_ITEMS: MenuItem[] = [
  { id: 'dashboard',         label: 'Dashboard',            icon: LayoutDashboard },
  { id: 'departments',       label: 'Department Management',icon: Building2 },
  { id: 'academic_periods',  label: 'Academic Periods',     icon: Calendar },
  { id: 'students',          label: 'Student Records',      icon: Users },
  { id: 'student_grades',    label: 'Student Grades',       icon: Award },
  { id: 'onboardings',       label: 'Onboardings',          icon: ClipboardList },
  { id: 'admissions',   label: 'Admissions',          icon: ClipboardList },
  { id: 'timetable',    label: 'Class Timetable',     icon: Clock },
  { id: 'transcripts',  label: 'Transcripts',         icon: FileText },
  { id: 'graduation',   label: 'Graduation Auditing', icon: GraduationCap },
  { id: 'certificates', label: 'Digital Certificates',icon: ShieldCheck },
  { id: 'audit_logs',   label: 'Audit Logs',          icon: ShieldAlert },
];

const TAB_LABELS: Record<string, string> = {
  ...Object.fromEntries(MENU_ITEMS.map(m => [m.id, m.label])),
  settings: 'Settings Board',
  registration: 'Registration Settings',
  messages: 'Messages',
};

// ─────────────────────────────────────────────────────────────────────────────
// Notification → Tab mapping
// ─────────────────────────────────────────────────────────────────────────────
function notifTab(n: RegistrarNotification): RegistrarTab {
  const { action } = n;
  if (action.startsWith('ADMISSION'))   return 'admissions';
  if (action.startsWith('STUDENT'))     return 'students';
  if (action.startsWith('COURSE_C') || action === 'COURSE_UPDATED' || action === 'COURSE_DEACTIVATED' || action === 'COURSE_REACTIVATED') return 'catalog';
  if (action.startsWith('OFFERING'))    return 'offerings';
  if (action.startsWith('ENROLLMENT'))  return 'enrollments';
  if (action.startsWith('TIMETABLE'))   return 'timetable';
  if (action.startsWith('TRANSCRIPT'))  return 'transcripts';
  if (action.startsWith('GRADUATION'))  return 'graduation';
  if (action.startsWith('CERTIFICATE')) return 'certificates';
  return 'audit_logs';
}

// ─────────────────────────────────────────────────────────────────────────────
// Convert real audit-log notifications into the format the shared Header expects
// ─────────────────────────────────────────────────────────────────────────────
function toHeaderNotifs(logs: RegistrarNotification[]) {
  return logs.map(n => ({
    id:   n.id,
    text: n.description,
    time: new Date(n.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    read: false,
    // store tab destination so we can use it on click (via searchResults hack)
    _tab: notifTab(n),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Build searchResults that also include real DB entities
// (The shared Header supports searchResults as { id: T; label: string; sub? }[])
// We extend it with real-time debounced search through the API.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────
export default function RegistrarDashboardPage() {
  const [activeTab,      setRawTab]   = useState<RegistrarTab>('dashboard');
  const [tabLoading,     setTabLoading]  = useState(false);
  const [mobileMenuOpen,   setMM]     = useState(false);
  const [logoutOpen,       setLogout] = useState(false);

  const [profile,       setProfile]  = useState<RegistrarProfile | null>(null);
  const [auditLogs,     setAuditLogs] = useState<RegistrarNotification[]>([]);

  // ── TVET / Short Program switch — persisted across page navigation ─────────
  const [registrarProgramType, setRegistrarProgramType] = useState<'TVET' | 'SHORT_PROGRAM'>('TVET');
  const [isClient, setIsClient] = useState(false);

  // Hydrate from localStorage after mount (client-side only)
  useEffect(() => {
    setIsClient(true);
    const saved = localStorage.getItem('registrar_program_type');
    if (saved === 'TVET' || saved === 'SHORT_PROGRAM') {
      setRegistrarProgramType(saved);
    }
  }, []);

  const setProgramType = (pt: 'TVET' | 'SHORT_PROGRAM') => {
    setRegistrarProgramType(pt);
    if (typeof window !== 'undefined') {
      localStorage.setItem('registrar_program_type', pt);
    }
  };

  // ── Real-time notification badge ────────────────────────────────────────────
  const { unreadCount, playNotificationSound } = useRealtimeNotifications({
    enabled: true,
  });


  // ── Sidebar count badges, for the selected program:
  //    • onboardings — students still onboarding (not yet Finance-verified)
  //    • admissions  — Finance-verified students waiting for Registrar approval
  //    Each badge uses the `total` of the same list the tab shows. Refreshed on
  //    program switch, tab change, new notifications, tab focus, and every minute.
  const [navCounts, setNavCounts] = useState<Partial<Record<RegistrarTab, number>>>({});
  const refreshNavCounts = useCallback(async () => {
    const sources: [RegistrarTab, string][] = [
      ['onboardings', `/api/registrar/onboardings?limit=1&programType=${registrarProgramType}`],
      ['admissions',  `/api/registrar/admissions?approved=false&limit=1&programType=${registrarProgramType}`],
    ];
    const results = await Promise.all(sources.map(async ([tab, url]) => {
      try {
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) return null;
        const data = await res.json() as { total?: number };
        return [tab, data.total ?? 0] as const;
      } catch { return null; } // badges are best-effort
    }));
    setNavCounts(prev => {
      const next = { ...prev };
      for (const r of results) if (r) next[r[0]] = r[1];
      return next;
    });
  }, [registrarProgramType]);

  useEffect(() => {
    if (!isClient) return;
    refreshNavCounts();
    const timer = setInterval(refreshNavCounts, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refreshNavCounts(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [isClient, refreshNavCounts, activeTab, unreadCount]);

  // Real-time search state — debounced API query
  const [searchQuery,   setSearchQuery]  = useState('');
  const [searchResults, setSearchResults] = useState<{ id: RegistrarTab; label: string; sub?: string }[]>([]);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { toast, show: showToast, hide: hideToast } = useToast();

  // Load real profile + recent audit activity on mount
  useEffect(() => {
    settingsApi.getProfile().then(setProfile).catch(() => {});
    notificationsApi.list(12).then(r => {
      const logs = r.logs ?? [];
      setAuditLogs(logs);

    }).catch(() => {});
  }, []);

  // Debounced real search — queries /api/registrar/search?q=
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const q = searchQuery.trim();
    if (q.length < 2) { setSearchResults([]); return; }

    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/registrar/search?q=${encodeURIComponent(q)}`, { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json();
        // Map DB results + tab results into the Header's expected shape.
        // DB results all map to a tab (e.g. multiple offerings → 'offerings').
        // We deduplicate: keep only the first DB result per tab, then add
        // tab-name matches that don't overlap. This prevents duplicate keys.
        const seen = new Set<string>();
        const dbMapped: { id: RegistrarTab; label: string; sub?: string }[] = [];
        for (const r of (data.results ?? [])) {
          const key = `${r.type}:${r.tab}`;
          if (!seen.has(key)) {
            seen.add(key);
            dbMapped.push({
              id:    r.tab as RegistrarTab,
              label: r.label,
              sub:   r.sub ? `${r.type.toUpperCase()} · ${r.sub}` : r.type.toUpperCase(),
            });
          }
        }
        const tabMatches = MENU_ITEMS
          .filter(m => m.label.toLowerCase().includes(q.toLowerCase()) && !seen.has(`tab:${m.id}`))
          .map(m => ({ id: m.id as RegistrarTab, label: m.label, sub: 'Navigate to section' }));
        setSearchResults([...dbMapped, ...tabMatches].slice(0, 12));
      } catch { /* silently */ }
    }, 280);
  }, [searchQuery]);

  const setActiveTab = useCallback((tab: RegistrarTab) => {
    if (tab === activeTab) return;
    setTabLoading(true);
    setTimeout(() => { setRawTab(tab); setTabLoading(false); }, 120);
  }, [activeTab]);

  const handleMarkAllRead = useCallback(() => {}, []);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    window.location.href = '/signin';
  };

  const NAV_BADGE_VARIANT: Partial<Record<RegistrarTab, 'rose' | 'amber'>> = {
    onboardings: 'amber',
    admissions:  'rose',
  };
  const sidebarNavItems: GenericNavItem<RegistrarTab>[] = MENU_ITEMS.map(item => {
    const count = navCounts[item.id] ?? 0;
    return {
      id: item.id, label: item.label, icon: <item.icon className="w-5 h-5" />,
      ...(count > 0
        ? { badge: count > 99 ? '99+' : String(count), badgeVariant: NAV_BADGE_VARIANT[item.id] ?? 'gold' }
        : {}),
    };
  });

  const mobileNavItems: GenericMobileNavItem<RegistrarTab>[] = [
    { id: 'dashboard',      label: 'Home',       icon: <LayoutDashboard /> },
    { id: 'students',       label: 'Students',   icon: <Users /> },
    { id: 'admissions',     label: 'Intake',     icon: <ClipboardList />, dot: (navCounts.admissions ?? 0) > 0 },
    { id: 'student_grades', label: 'Grades',     icon: <Award /> },
    { id: 'graduation',     label: 'Grad',       icon: <GraduationCap /> },
  ];

  // Convert real audit logs to the notification shape the Header expects
  const headerNotifications = toHeaderNotifs(auditLogs);

  const renderView = () => {
    if (tabLoading) return <SkeletonPage />;
    switch (activeTab) {
      case 'dashboard':         return <DashboardOverview setActiveTab={setActiveTab} programType={registrarProgramType} />;
      case 'departments':       return <RegistrarDepartmentsView />;
      case 'academic_periods':  return <AcademicPeriodsView programType={registrarProgramType} />;
      case 'students':          return <RegistrarStudentsView programType={registrarProgramType} />;
      case 'student_grades':    return <StudentGradesView programType={registrarProgramType} />;
      case 'onboardings':       return <RegistrarOnboardingsView programType={registrarProgramType} />;
      case 'admissions':   return <AdmissionsManagement programType={registrarProgramType} />;
      case 'catalog':      return <CourseCatalog programType={registrarProgramType} />;
      case 'offerings':    return <CourseOfferings programType={registrarProgramType} />;
      case 'timetable':    return <ClassTimetable />;
      case 'registration': return <RegistrarSettings initialTab="registration" />;
      case 'enrollments':  return <EnrollmentManagement programType={registrarProgramType} />;
      case 'transcripts':  return <TranscriptServices programType={registrarProgramType} />;
      case 'graduation':   return <GraduationAuditing programType={registrarProgramType} />;
      case 'certificates': return <DigitalCertificates programType={registrarProgramType} />;
      case 'reports':      return <InteractiveReports programType={registrarProgramType} />;
      case 'audit_logs':   return <AuditLogsTimeline />;
      case 'notifications': return <NotificationsView />;
      case 'settings':     return <RegistrarSettings initialTab="account" />;
      case 'messages':     return <MessagingView />;
      default:             return null;
    }
  };

  return (
    <>
      <ToastContainer variant={toast.variant} message={toast.message} visible={toast.visible} onDismiss={hideToast} />

      {/* Theme-aware background — same pattern as other dashboards */}
      <div className="dashboard-bg" aria-hidden="true" />

      <div className="dashboard-content">


        {/* ── Right: header + scrollable content ── */}
        <div className={`flex-1 flex flex-col min-h-screen overflow-y-auto max-w-full lg:pl-64`}>

          {/* Shared Header — sticky top-0 inside this scroll container */}
          <Header<RegistrarTab>
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            portalLabel="Registrar Desk"
            tabLabels={TAB_LABELS}
            notifications={headerNotifications}
            unreadCount={unreadCount}
            onMarkAllRead={handleMarkAllRead}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            searchResults={searchResults}
            onMobileMenuToggle={() => setMM(true)}
            onNotificationClick={(id) => {
              const log = auditLogs.find(l => l.id === id);
              if (log) setActiveTab(notifTab(log));
            }}
            profile={{
              name:          profile?.fullName ?? 'Registrar',
              avatar:        undefined,
              roleLabel:     'Registrar Desk',
              onAvatarClick: () => setActiveTab('settings'),
            }}
          />
          <Sidebar<RegistrarTab>
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            navItems={sidebarNavItems}
            portalTitle="Registrar"
            onLogout={() => setLogout(true)}
            showChat={true}
            profile={{ name: profile?.fullName ?? 'Registrar', avatar: undefined, department: 'Registrar Desk', employeeId: 'REG-2024-001' }}
            drawerOpen={mobileMenuOpen} onDrawerClose={() => setMM(false)}
          />

          {/* Page content */}
          <main id="main-content" className="flex-1 px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-8 max-w-[1600px] w-full mx-auto">

            {/* ── Program Type Switcher ── */}
            <div className="flex items-center gap-3 mb-6">
              <div className="flex items-center gap-1 p-1 rounded-2xl bg-(--bg-secondary) border border-(--border-default) shadow-sm">
                <button
                  id="reg-switch-tvet"
                  onClick={() => setProgramType('TVET')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                    registrarProgramType === 'TVET'
                      ? 'bg-(--brand-gold) text-(--text-inverse) shadow-md'
                      : 'text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay)'
                  }`}
                >
                  {registrarProgramType === 'TVET' ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                  TVET
                </button>
                <button
                  id="reg-switch-sp"
                  onClick={() => setProgramType('SHORT_PROGRAM')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                    registrarProgramType === 'SHORT_PROGRAM'
                      ? 'bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-md'
                      : 'text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay)'
                  }`}
                >
                  {registrarProgramType === 'SHORT_PROGRAM' ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                  Short Program
                </button>
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={`${activeTab}-${registrarProgramType}`}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.25 }}
              >
                {renderView()}
              </motion.div>
            </AnimatePresence>
          </main>

        </div>

        {/* ── Bottom mobile nav ── */}
        <MobileNav<RegistrarTab> onMenu={() => setMM(true)}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          items={mobileNavItems}
        />
      </div>


      <DHLogoutModal isOpen={logoutOpen} onClose={() => setLogout(false)} onConfirm={handleLogout} />
    </>
  );
}
