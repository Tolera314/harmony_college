'use client';

import React from 'react';
import { HRNavTab } from '../../types/hr';
import { LayoutDashboard, Users, TrendingUp, FolderOpen, Bell } from 'lucide-react';
import { MobileNav, GenericMobileNavItem } from '../layout/MobileNav';

interface HRMobileNavProps {
  activeTab: HRNavTab;
  setActiveTab: (tab: HRNavTab) => void;
  unreadCount: number;
  pendingLeave?: number;
  onMenu?: () => void;
}

export const HRMobileNav: React.FC<HRMobileNavProps> = ({ activeTab, setActiveTab, unreadCount, onMenu }) => {
  const items: GenericMobileNavItem<HRNavTab>[] = [
    { id: 'overview', label: 'Home', icon: <LayoutDashboard /> },
    { id: 'employees', label: 'Staff', icon: <Users /> },
    { id: 'performance', label: 'Reviews', icon: <TrendingUp /> },
    { id: 'documents', label: 'Docs', icon: <FolderOpen /> },
    { id: 'notifications', label: 'Alerts', icon: <Bell />, dot: unreadCount > 0 },
  ];
  return <MobileNav<HRNavTab> activeTab={activeTab} setActiveTab={setActiveTab} items={items} onMenu={onMenu} pillId="HRMobileNavPill" />;
};
