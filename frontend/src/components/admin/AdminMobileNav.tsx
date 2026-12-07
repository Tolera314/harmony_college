'use client';

import React from 'react';
import { AdminNavTab } from '../../types/admin';
import { LayoutDashboard, Users, GraduationCap, BarChart3, Bell } from 'lucide-react';
import { MobileNav, GenericMobileNavItem } from '../layout/MobileNav';

interface AdminMobileNavProps {
  activeTab: AdminNavTab;
  setActiveTab: (tab: AdminNavTab) => void;
  unreadCount: number;
  onMenu?: () => void;
}

export const AdminMobileNav: React.FC<AdminMobileNavProps> = ({ activeTab, setActiveTab, unreadCount, onMenu }) => {
  const items: GenericMobileNavItem<AdminNavTab>[] = [
    { id: 'overview', label: 'Home', icon: <LayoutDashboard /> },
    { id: 'users', label: 'Users', icon: <Users /> },
    { id: 'students', label: 'Students', icon: <GraduationCap /> },
    { id: 'reports', label: 'Reports', icon: <BarChart3 /> },
    { id: 'notifications', label: 'Alerts', icon: <Bell />, dot: unreadCount > 0 },
  ];
  return <MobileNav<AdminNavTab> activeTab={activeTab} setActiveTab={setActiveTab} items={items} onMenu={onMenu} pillId="AdminMobileNavPill" />;
};
