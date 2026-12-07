'use client';

import React from 'react';
import { InstructorNavTab } from '../../types/instructor';
import { LayoutDashboard, BookOpen, CalendarCheck, ClipboardList, Bell } from 'lucide-react';
import { MobileNav, GenericMobileNavItem } from '../layout/MobileNav';

interface InMobileNavProps {
  activeTab: InstructorNavTab;
  setActiveTab: (tab: InstructorNavTab) => void;
  unreadCount: number;
  pendingGrades: number;
  activeSession: boolean;
  onMenu?: () => void;
}

export const InMobileNav: React.FC<InMobileNavProps> = ({ activeTab, setActiveTab, unreadCount, pendingGrades, activeSession, onMenu }) => {
  const items: GenericMobileNavItem<InstructorNavTab>[] = [
    { id: 'overview', label: 'Home', icon: <LayoutDashboard /> },
    { id: 'my_classes', label: 'Classes', icon: <BookOpen /> },
    { id: 'attendance', label: 'Attend', icon: <CalendarCheck />, dot: activeSession },
    { id: 'grades', label: 'Grades', icon: <ClipboardList />, dot: pendingGrades > 0 },
    { id: 'notifications', label: 'Alerts', icon: <Bell />, dot: unreadCount > 0 },
  ];
  return <MobileNav<InstructorNavTab> activeTab={activeTab} setActiveTab={setActiveTab} items={items} onMenu={onMenu} pillId="InMobileNavPill" />;
};
