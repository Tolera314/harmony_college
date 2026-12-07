'use client';

import React from 'react';
import { HRNavTab, HROfficerProfile } from '../../types/hr';
import {
  LayoutDashboard, Users, TrendingUp, FolderOpen, BarChart3, Bell, ClipboardList, History,
} from 'lucide-react';
import { DashboardNav, DashNavItem } from '../layout/DashboardNav';

interface HRSidebarProps {
  activeTab: HRNavTab;
  setActiveTab: (tab: HRNavTab) => void;
  profile: HROfficerProfile;
  unreadCount: number;
  pendingLeave: number;
  onLogout: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}

export const HRSidebar: React.FC<HRSidebarProps> = ({
  activeTab, setActiveTab, profile, unreadCount, onLogout, drawerOpen, onDrawerClose,
}) => {
  const items: DashNavItem<HRNavTab>[] = [
    { id: 'overview',       label: 'Dashboard',          icon: <LayoutDashboard /> },
    { id: 'employees',      label: 'Employees',          icon: <Users /> },
    { id: 'performance',    label: 'Performance',        icon: <TrendingUp /> },
    { id: 'documents',      label: 'Documents',          icon: <FolderOpen /> },
    { id: 'salary_history', label: 'Salary & Contracts', icon: <History /> },
    { id: 'reports',        label: 'Reports',            icon: <BarChart3 /> },
    {
      id: 'notifications',  label: 'Notifications',      icon: <Bell />,
      badge: unreadCount > 0 ? String(unreadCount) : undefined, badgeVariant: 'rose',
    },
    { id: 'audit_log',      label: 'Audit Logs',         icon: <ClipboardList /> },
  ];

  return (
    <DashboardNav
      items={items}
      activeTab={activeTab}
      onSelect={setActiveTab}
      primaryCount={6}
      drawerOpen={drawerOpen}
      onDrawerClose={onDrawerClose}
      roleLabel="HR Officer"
      context={(
        <>
          <p className="font-semibold text-(--text-primary) leading-tight">{profile.department}</p>
          {profile.currentPayrollMonth && <p className="mt-0.5 text-(--text-muted)">{profile.currentPayrollMonth}</p>}
        </>
      )}
      profile={{ name: profile.name, avatar: profile.avatar, meta: profile.employeeId }}
      onLogout={onLogout}
    />
  );
};
