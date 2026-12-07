'use client';

import React from 'react';
import { FONavTab } from '../../types/finance';
import { LayoutDashboard, CreditCard, Landmark, BarChart3, Bell } from 'lucide-react';
import { MobileNav, GenericMobileNavItem } from '../layout/MobileNav';

interface FOMobileNavProps {
  activeTab: FONavTab;
  setActiveTab: (tab: FONavTab) => void;
  overdueCount: number;
  unreadCount: number;
  onMenu?: () => void;
}

export const FOMobileNav: React.FC<FOMobileNavProps> = ({ activeTab, setActiveTab, overdueCount, unreadCount, onMenu }) => {
  const items: GenericMobileNavItem<FONavTab>[] = [
    { id: 'overview', label: 'Home', icon: <LayoutDashboard /> },
    { id: 'payment_submissions', label: 'Payments', icon: <CreditCard /> },
    { id: 'tuition_setup', label: 'Fees', icon: <Landmark />, dot: overdueCount > 0 },
    { id: 'reports', label: 'Reports', icon: <BarChart3 /> },
    { id: 'notifications', label: 'Alerts', icon: <Bell />, dot: unreadCount > 0 },
  ];
  return <MobileNav<FONavTab> activeTab={activeTab} setActiveTab={setActiveTab} items={items} onMenu={onMenu} pillId="FOMobileNavPill" />;
};
