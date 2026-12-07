'use client';

import React from 'react';
import { DHNavTab } from '../../types/department';
import { LayoutDashboard, BookOpen, UserCog, GraduationCap, Bell } from 'lucide-react';
import { MobileNav, GenericMobileNavItem } from '../layout/MobileNav';

interface DHMobileNavProps {
  activeTab: DHNavTab;
  setActiveTab: (tab: DHNavTab) => void;
  pendingCount: number;
  unreadCount: number;
  onMenu?: () => void;
}

export const DHMobileNav: React.FC<DHMobileNavProps> = ({ activeTab, setActiveTab, pendingCount, unreadCount, onMenu }) => {
  const items: GenericMobileNavItem<DHNavTab>[] = [
    { id: 'overview', label: 'Home', icon: <LayoutDashboard /> },
    { id: 'semesters', label: 'Terms', icon: <BookOpen />, dot: pendingCount > 0 },
    { id: 'instructors', label: 'Staff', icon: <UserCog /> },
    { id: 'students', label: 'Students', icon: <GraduationCap /> },
    { id: 'notifications', label: 'Alerts', icon: <Bell />, dot: unreadCount > 0 },
  ];
  return <MobileNav<DHNavTab> activeTab={activeTab} setActiveTab={setActiveTab} items={items} onMenu={onMenu} pillId="DHMobileNavPill" />;
};
