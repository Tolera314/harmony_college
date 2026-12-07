'use client';

import React from 'react';
import { DHNavTab, DHProfile } from '../../types/department';
import {
  LayoutDashboard, Users, GraduationCap, BarChart3, Bell,
  GitBranch, UserCog, CalendarDays, TrendingUp,
  CalendarCheck,
} from 'lucide-react';
import { DashboardNav, DashNavItem } from '../layout/DashboardNav';

interface DHSidebarProps {
  activeTab: DHNavTab;
  setActiveTab: (tab: DHNavTab) => void;
  profile: DHProfile;
  pendingCount: number;
  unreadCount: number;
  newAdmissionsCount?: number;
  onLogout: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}

export const DHSidebar: React.FC<DHSidebarProps> = ({
  activeTab, setActiveTab, profile, unreadCount, newAdmissionsCount = 0, onLogout, drawerOpen, onDrawerClose,
}) => {
  const items: DashNavItem<DHNavTab>[] = [
    { id: 'overview',             label: 'Dashboard',            icon: <LayoutDashboard /> },
    { id: 'semesters',            label: 'Terms & Semesters',    icon: <CalendarDays /> },
    { id: 'instructors',          label: 'Instructors',          icon: <UserCog /> },
    {
      id: 'students', label: 'Students', icon: <GraduationCap />,
      badge: newAdmissionsCount > 0 ? `${newAdmissionsCount} New` : undefined, badgeVariant: 'gold',
    },
    { id: 'classes',              label: 'Classes & Sections',   icon: <GitBranch /> },
    { id: 'attendance',           label: 'Attendance',           icon: <CalendarCheck /> },
    { id: 'academic_performance', label: 'Academic Performance', icon: <TrendingUp /> },
    { id: 'reports',              label: 'Department Reports',   icon: <BarChart3 /> },
    {
      id: 'notifications', label: 'Notifications', icon: <Bell />,
      badge: unreadCount > 0 ? String(unreadCount) : undefined, badgeVariant: 'rose',
    },
    { id: 'audit_log',            label: 'Audit Log',            icon: <Users /> },
  ];

  return (
    <DashboardNav
      items={items}
      activeTab={activeTab}
      onSelect={setActiveTab}
      primaryCount={6}
      drawerOpen={drawerOpen}
      onDrawerClose={onDrawerClose}
      roleLabel="Department Head"
      context={(
        <>
          <p className="font-semibold text-(--text-primary) leading-tight">{profile.department}</p>
          {profile.currentSemester && <p className="mt-0.5 text-(--text-muted)">{profile.currentSemester}</p>}
        </>
      )}
      profile={{ name: profile.name, avatar: profile.avatar, meta: profile.employeeId }}
      onLogout={onLogout}
    />
  );
};
