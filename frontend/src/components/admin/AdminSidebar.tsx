'use client';

import React from 'react';
import { AdminNavTab, AdminProfile } from '../../types/admin';
import {
  LayoutDashboard, Users, GraduationCap, UserCheck, Building2, BookOpen,
  ClipboardList, CalendarCheck, DollarSign, Users2, CreditCard, FolderOpen,
  BarChart3, FileText, Shield, HardDrive, Settings2, Bell,
} from 'lucide-react';
import { DashboardNav, DashNavItem } from '../layout/DashboardNav';

interface AdminSidebarProps {
  activeTab: AdminNavTab;
  setActiveTab: (tab: AdminNavTab) => void;
  profile: AdminProfile;
  unreadCount: number;
  onLogout: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}

const GROUP_LABELS: Record<string, string> = {
  executive: 'Executive',
  identity: 'Identity',
  academic: 'Academic',
  operations: 'Operations',
  system: 'System',
};

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeTab, setActiveTab, profile, unreadCount, onLogout, drawerOpen, onDrawerClose,
}) => {
  const items: DashNavItem<AdminNavTab>[] = [
    { id: 'overview',      label: 'Dashboard',         icon: <LayoutDashboard />, group: 'executive' },
    { id: 'users',         label: 'Users & Roles',     icon: <Users />,           group: 'identity' },
    { id: 'students',      label: 'Students',          icon: <GraduationCap />,   group: 'identity' },
    { id: 'faculty',       label: 'Faculty',           icon: <UserCheck />,       group: 'identity' },
    { id: 'departments',   label: 'Departments',       icon: <Building2 />,       group: 'academic' },
    { id: 'programs',      label: 'Programs',          icon: <BookOpen />,        group: 'academic' },
    { id: 'admissions',    label: 'Admissions',        icon: <ClipboardList />,   group: 'academic' },
    { id: 'attendance',    label: 'Attendance',        icon: <CalendarCheck />,   group: 'academic' },
    { id: 'finance',       label: 'Finance',           icon: <DollarSign />,      group: 'operations' },
    { id: 'hr',            label: 'HR',                icon: <Users2 />,          group: 'operations' },
    { id: 'payments',      label: 'Payments',          icon: <CreditCard />,      group: 'operations' },
    { id: 'documents',     label: 'Documents',         icon: <FolderOpen />,      group: 'operations' },
    { id: 'reports',       label: 'Reports',           icon: <BarChart3 />,       group: 'operations' },
    { id: 'audit_logs',    label: 'Audit Logs',        icon: <FileText />,        group: 'system' },
    { id: 'security',      label: 'Security',          icon: <Shield />,          group: 'system' },
    { id: 'backup',        label: 'Backup & Recovery', icon: <HardDrive />,       group: 'system' },
    { id: 'system_config', label: 'System Config',     icon: <Settings2 />,       group: 'system' },
    {
      id: 'notifications', label: 'Notifications', icon: <Bell />, group: 'system',
      badge: unreadCount > 0 ? String(unreadCount) : undefined, badgeVariant: 'rose',
    },
  ];

  return (
    <DashboardNav
      items={items}
      activeTab={activeTab}
      onSelect={setActiveTab}
      primaryCount={6}
      drawerOpen={drawerOpen}
      onDrawerClose={onDrawerClose}
      roleLabel="Super Admin"
      groupLabels={GROUP_LABELS}
      profile={{ name: profile.name, avatar: profile.avatar, meta: 'Super Admin' }}
      onLogout={onLogout}
    />
  );
};
