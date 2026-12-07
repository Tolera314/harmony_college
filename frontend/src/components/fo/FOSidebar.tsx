'use client';

import React from 'react';
import { FONavTab, FOProfile } from '../../types/finance';
import {
  LayoutDashboard, Users, CreditCard, AlertTriangle,
  BarChart3, Bell, ClipboardList, Landmark, Wallet,
} from 'lucide-react';
import { DashboardNav, DashNavItem } from '../layout/DashboardNav';

interface FOSidebarProps {
  activeTab: FONavTab;
  setActiveTab: (tab: FONavTab) => void;
  profile: FOProfile;
  unreadCount: number;
  overdueCount: number;
  onLogout: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}

export const FOSidebar: React.FC<FOSidebarProps> = ({
  activeTab, setActiveTab, profile, unreadCount, overdueCount, onLogout, drawerOpen, onDrawerClose,
}) => {
  const items: DashNavItem<FONavTab>[] = [
    { id: 'overview',              label: 'Dashboard',             icon: <LayoutDashboard /> },
    { id: 'tuition_setup',         label: 'Monthly Fee Setup',     icon: <Landmark /> },
    { id: 'payment_submissions',   label: 'Payment Submissions',   icon: <CreditCard /> },
    { id: 'registration_payments', label: 'Reg. Fee Verification', icon: <ClipboardList /> },
    { id: 'payment_accounts',      label: 'Payment Accounts',      icon: <Wallet /> },
    {
      id: 'outstanding', label: 'Student Payments', icon: <AlertTriangle />,
      badge: overdueCount > 0 ? String(overdueCount) : undefined, badgeVariant: 'rose',
    },
    { id: 'staff_payments',        label: 'Staff Payments',        icon: <Users /> },
    { id: 'reports',               label: 'Financial Reports',     icon: <BarChart3 /> },
    {
      id: 'notifications', label: 'Notifications', icon: <Bell />,
      badge: unreadCount > 0 ? String(unreadCount) : undefined, badgeVariant: 'gold',
    },
    { id: 'audit_log',             label: 'Audit Log',             icon: <ClipboardList /> },
  ];

  return (
    <DashboardNav
      items={items}
      activeTab={activeTab}
      onSelect={setActiveTab}
      primaryCount={6}
      drawerOpen={drawerOpen}
      onDrawerClose={onDrawerClose}
      roleLabel="Finance Office"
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
