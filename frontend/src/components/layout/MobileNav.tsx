'use client';

import React from 'react';
import { NavTab } from '../../types';
import {
  LayoutDashboard,
  BookOpen,
  CalendarDays,
  ClipboardList,
  CreditCard,
  Menu,
} from 'lucide-react';
import { motion } from 'motion/react';

export interface GenericMobileNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ReactNode;
  dot?: boolean;
}

interface MobileNavProps<T extends string = NavTab> {
  activeTab: T;
  setActiveTab: (tab: T) => void;
  items?: GenericMobileNavItem<T>[];
  /** Opens the full navigation menu (the ☰ drawer). Adds a "Menu" button at the end. */
  onMenu?: () => void;
  /** Unique id for the active-pill animation when several bars exist. */
  pillId?: string;
}

const defaultStudentItems: GenericMobileNavItem<NavTab>[] = [
  { id: 'dashboard',   label: 'Home',      icon: <LayoutDashboard /> },
  { id: 'my_courses',  label: 'Courses',   icon: <BookOpen /> },
  { id: 'timetable',   label: 'Timetable', icon: <CalendarDays /> },
  { id: 'assignments', label: 'Tasks',     icon: <ClipboardList /> },
  { id: 'financials',  label: 'Fees',      icon: <CreditCard /> },
];

/**
 * Shared mobile bottom bar (below md): up to 5 main pages plus a ☰ Menu button
 * that opens the full navigation drawer. Items sit in an even, compact grid.
 */
export const MobileNav = <T extends string = NavTab>({
  activeTab, setActiveTab, items, onMenu, pillId = 'mobileNavPill',
}: MobileNavProps<T>) => {
  const navItems = (items ?? defaultStudentItems) as GenericMobileNavItem<T>[];
  const cols = navItems.length + (onMenu ? 1 : 0);
  const isListed = navItems.some(i => i.id === activeTab);

  const cell = (active: boolean) =>
    `relative flex flex-col items-center justify-center gap-1 h-14 min-w-0 rounded-xl font-sans transition-colors cursor-pointer ${
      active ? 'ds-mobile-nav-item-active' : 'ds-mobile-nav-item'
    }`;

  return (
    <div className="fixed bottom-0 inset-x-0 z-50 md:hidden px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pointer-events-none">
      <nav
        aria-label="Mobile bottom navigation"
        className="pointer-events-auto mx-auto max-w-md ds-mobile-nav backdrop-blur-xl border rounded-2xl shadow-lg grid gap-0.5 p-1"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <motion.button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              whileTap={{ scale: 0.92 }}
              aria-current={isActive ? 'page' : undefined}
              className={cell(isActive)}
            >
              {isActive && (
                <motion.span
                  layoutId={pillId}
                  className="absolute inset-0 ds-mobile-nav-pill rounded-xl"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                />
              )}
              <span className="relative z-10 [&>svg]:w-5 [&>svg]:h-5">
                {item.icon}
                {item.dot && <span className="absolute -top-0.5 -right-1 w-2 h-2 ds-mobile-nav-dot rounded-full border" />}
              </span>
              <span className="relative z-10 max-w-full truncate px-0.5 text-[11px] font-medium leading-none">{item.label}</span>
            </motion.button>
          );
        })}
        {onMenu && (
          <motion.button
            onClick={onMenu}
            whileTap={{ scale: 0.92 }}
            aria-label="Open full menu"
            className={cell(!isListed)}
          >
            {!isListed && <span className="absolute inset-0 ds-mobile-nav-pill rounded-xl" />}
            <span className="relative z-10"><Menu className="w-5 h-5" /></span>
            <span className="relative z-10 text-[11px] font-medium leading-none">Menu</span>
          </motion.button>
        )}
      </nav>
    </div>
  );
};
