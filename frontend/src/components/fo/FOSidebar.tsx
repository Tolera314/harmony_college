'use client';

import React from 'react';
import { FONavTab, FOProfile } from '../../types/finance';
import {
  LayoutDashboard, Users, CreditCard,
  BarChart3, Bell, ClipboardList, Landmark, Wallet, Banknote,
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
    {
      id: 'tuition_setup', label: 'Student Fees', icon: <Landmark />, section: 'payments',
      badge: overdueCount > 0 ? String(overdueCount) : undefined, badgeVariant: 'rose',
    },
    { id: 'payment_submissions',   label: 'Payment Submissions',   icon: <CreditCard />, section: 'payments' },
    { id: 'payment_accounts',      label: 'Payment Accounts',      icon: <Wallet />,     section: 'payments' },
    { id: 'staff_payments',        label: 'Staff Payments',        icon: <Users />,      section: 'payments' },
    { id: 'registration_payments', label: 'Reg. Fee Verification', icon: <ClipboardList /> },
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
      sections={{ payments: { label: 'Payments', icon: <Banknote /> } }}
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
