'use client';

import React from 'react';
import { InstructorNavTab, InstructorProfile } from '../../types/instructor';
import {
  LayoutDashboard, BookOpen, CalendarCheck, CalendarDays, GraduationCap, ClipboardList,
  BarChart3, Bell, FileText, ClipboardCheck, HelpCircle,
} from 'lucide-react';
import { DashboardNav, DashNavItem } from '../layout/DashboardNav';

interface InSidebarProps {
  activeTab: InstructorNavTab;
  setActiveTab: (tab: InstructorNavTab) => void;
  profile: InstructorProfile;
  unreadCount: number;
  pendingGrades: number;
  activeSession: boolean;
  onLogout: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}

export const InSidebar: React.FC<InSidebarProps> = ({
  activeTab, setActiveTab, profile, unreadCount, pendingGrades, activeSession, onLogout, drawerOpen, onDrawerClose,
}) => {
  const items: DashNavItem<InstructorNavTab>[] = [
    { id: 'overview',    label: 'Dashboard',       icon: <LayoutDashboard /> },
    { id: 'my_classes',  label: 'My Classes',      icon: <BookOpen /> },
    { id: 'schedule',    label: 'My Schedule',     icon: <CalendarDays /> },
    {
      id: 'attendance', label: 'Attendance', icon: <CalendarCheck />,
      badge: activeSession ? 'Live' : undefined, badgeVariant: 'emerald',
    },
    { id: 'students',    label: 'Students',        icon: <GraduationCap /> },
    {
      id: 'grades', label: 'Grades', icon: <ClipboardList />,
      badge: pendingGrades > 0 ? String(pendingGrades) : undefined, badgeVariant: 'gold',
    },
    { id: 'assignments', label: 'Assignments',     icon: <ClipboardCheck /> },
    { id: 'quizzes',     label: 'Quizzes & Exams', icon: <HelpCircle /> },
    { id: 'reports',     label: 'Reports',         icon: <BarChart3 /> },
    {
      id: 'notifications', label: 'Notifications', icon: <Bell />,
      badge: unreadCount > 0 ? String(unreadCount) : undefined, badgeVariant: 'rose',
    },
    { id: 'audit_log',   label: 'Audit Log',       icon: <FileText /> },
  ];

  return (
    <DashboardNav
      items={items}
      activeTab={activeTab}
      onSelect={setActiveTab}
      primaryCount={6}
      drawerOpen={drawerOpen}
      onDrawerClose={onDrawerClose}
      roleLabel="Instructor"
      context={(
        <>
          <p className="font-semibold text-(--text-primary) leading-tight">{profile.specialization}</p>
          {profile.currentSemester && <p className="mt-0.5 text-(--text-muted)">{profile.currentSemester}</p>}
        </>
      )}
      profile={{ name: profile.name, avatar: profile.avatar, meta: profile.employeeId }}
      onLogout={onLogout}
    />
  );
};
