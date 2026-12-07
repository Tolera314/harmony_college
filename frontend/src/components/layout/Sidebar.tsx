'use client';

import React from 'react';
import { NavTab, StudentProfile } from '../../types';
import {
  LayoutDashboard,
  BookOpen,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  Calculator,
  CreditCard,
  BarChart3,
  HelpCircle,
  Settings,
  LogOut,
  ChevronRight,
  UserCheck,
  UserCircle,
} from 'lucide-react';
import { DashboardNav } from './DashboardNav';

export interface GenericNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  badgeVariant?: 'gold' | 'rose' | 'amber' | 'emerald';
  locked?: boolean;
}

interface SidebarProps<T extends string = NavTab> {
  activeTab: T;
  setActiveTab: (tab: T) => void;
  profile?: {
    name?: string;
    id?: string;
    avatar?: string;
    major?: string;
    department?: string;
    employeeId?: string;
  };
  navItems?: GenericNavItem<T>[];
  portalTitle?: string;
  onLogout?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  showChat?: boolean;
  /** How many items show as top tabs before "More". */
  primaryCount?: number;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}

const defaultStudentNavItems: GenericNavItem<NavTab>[] = [
  { id: 'dashboard',    label: 'Dashboard',            icon: <LayoutDashboard className="w-5 h-5" /> },
  { id: 'my_courses',   label: 'My Courses',           icon: <BookOpen className="w-5 h-5" />, badge: 'Fall 24' },
  { id: 'timetable',    label: 'My Timetable',         icon: <CalendarDays className="w-5 h-5" /> },
  { id: 'assignments',  label: 'Assignments',          icon: <ClipboardList className="w-5 h-5" />, badge: '3 Due', badgeVariant: 'amber' },
  { id: 'quizzes',      label: 'Quizzes & Exams',      icon: <HelpCircle className="w-5 h-5" /> },
  { id: 'financials',   label: 'Financials & Tuition', icon: <CreditCard className="w-5 h-5" /> },
  { id: 'profile',      label: 'My Profile',           icon: <UserCircle className="w-5 h-5" /> },
];

export const Sidebar = <T extends string = NavTab>({
  activeTab,
  setActiveTab,
  profile,
  navItems,
  portalTitle = 'College SIS',
  onLogout,
  showChat = true,
  primaryCount = 6,
  drawerOpen,
  onDrawerClose,
}: SidebarProps<T>) => {
  const items = (navItems ?? defaultStudentNavItems) as GenericNavItem<T>[];
  const meta = profile?.id ? `ID: ${profile.id}` : profile?.department ?? profile?.employeeId ?? '';

  return (
    <DashboardNav
      items={items}
      activeTab={activeTab}
      onSelect={setActiveTab}
      primaryCount={primaryCount}
      drawerOpen={drawerOpen}
      onDrawerClose={onDrawerClose}
      roleLabel={portalTitle}
      profile={profile ? { name: profile.name, avatar: profile.avatar, meta } : undefined}
      showMessages={showChat}
      onLogout={onLogout}
    />
  );
};
