'use client';

import React, { useState } from 'react';
import { DHNavTab, DHProfile, DHNotification } from '../../types/department';
import { Search, Bell, ChevronRight, Command, X, Menu, Settings, LogOut, ArrowLeftRight } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Badge } from '../ui/Badge';
import ThemeToggle from '../ThemeToggle';
import { RoleSwitcher } from '../ui/RoleSwitcher';
import type { SwitchableRole } from '@/src/hooks/useRoleSwitch';

interface DHHeaderProps {
  activeTab: DHNavTab;
  setActiveTab: (tab: DHNavTab) => void;
  profile: DHProfile;
  notifications: DHNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onOpenSearch: () => void;
  semesterLabel?: string;
  onMobileMenuToggle?: () => void;
  onLogout?: () => void;
  /** Roles the current user is authorized for (multi-role support) */
  availableRoles?: string[];
  /** Called when the user wants to switch to a different role portal */
  onSwitchRole?: (role: SwitchableRole) => void;
  /** Role currently being switched to (shows a spinner on the switcher) */
  switchingRole?: SwitchableRole | null;
}

const tabLabels: Record<DHNavTab, string> = {
  overview:             'Dashboard Overview',
  programs:             'Programs',
  semesters:            'Terms & Semesters',
  instructors:          'Instructors',
  students:             'Student Performance',
  classes:              'Classes & Sections',
  course_assignments:   'Course Assignments',
  academic_performance: 'Academic Performance',
  academic_monitoring:  'Academic Monitoring',
  attendance:           'Attendance',
  reports:              'Department Reports',
  notifications:        'Notification Center',
  audit_log:            'Audit Log',
  settings:             'Settings',
  messages:             'Messages',
};

export const DHHeader: React.FC<DHHeaderProps> = ({
  activeTab, setActiveTab, profile, notifications, unreadCount, onMarkRead, onOpenSearch, semesterLabel, onMobileMenuToggle, onLogout, availableRoles, onSwitchRole, switchingRole,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full ds-header backdrop-blur-xl border-b h-16 flex items-center transition-all duration-300">
      <div className="flex justify-between items-center w-full px-4 sm:px-6 py-3">

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 sm:gap-3">
          {onMobileMenuToggle && (
            <button
              onClick={onMobileMenuToggle}
              className="inline-flex lg:hidden items-center justify-center w-10 h-10 shrink-0 rounded-lg border border-(--border-default) bg-(--hover-overlay) text-(--text-primary) hover:text-(--brand-gold) transition-colors cursor-pointer"
              aria-label="Toggle Navigation Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <button onClick={() => setActiveTab('overview')} className="whitespace-nowrap lg:hidden font-serif text-lg sm:text-2xl font-bold tracking-tight hover:opacity-80 transition-opacity" style={{ color: 'var(--text-primary)' }}>
            Harmony <span style={{ color: 'var(--brand-gold)' }}>College</span>
          </button>
          <div className="hidden sm:block lg:hidden h-4 w-px mx-1" style={{ backgroundColor: 'var(--border-strong)' }} />
          <nav className="hidden sm:flex items-center gap-1.5 text-xs lg:text-sm" style={{ color: 'var(--text-muted)' }} aria-label="Breadcrumb">
            <button onClick={() => setActiveTab('overview')} className="hover:text-(--brand-gold) transition-colors font-medium">Portal</button>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" style={{ color: 'var(--text-faint)' }} />
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{tabLabels[activeTab]}</span>
          </nav>
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          <Badge variant="gold" className="hidden sm:inline-flex">{semesterLabel}</Badge>
          {/* HOD identity badge */}
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border"
            style={{ backgroundColor: 'var(--accent-gold-subtle)', borderColor: 'var(--accent-gold-border)' }}>
            <span className="font-mono text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--brand-gold)' }}>HOD</span>
            <span className="w-px h-3" style={{ backgroundColor: 'var(--accent-gold-border)' }} />
            <span className="font-sans text-[11px] font-semibold truncate max-w-[120px]" style={{ color: 'var(--text-primary)' }}>
              {profile.department}
            </span>
          </div>

          <button onClick={onOpenSearch}
            className="hidden md:flex items-center justify-between gap-3 px-3.5 py-1.5 ds-search border rounded-full text-xs w-48 lg:w-56 transition-all"
            aria-label="Global search">
            <div className="flex items-center gap-2 truncate">
              <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-faint)' }} />
              <span className="truncate">Search faculty, courses...</span>
            </div>
            <kbd className="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 border rounded text-[10px] font-mono" style={{ backgroundColor: 'var(--hover-overlay)', borderColor: 'var(--border-default)', color: 'var(--text-faint)' }}>
              <Command className="w-2.5 h-2.5" /> K
            </kbd>
          </button>
          <button onClick={onOpenSearch} className="md:hidden p-2 rounded-full transition-colors" style={{ color: 'var(--text-muted)' }} aria-label="Search">
            <Search className="w-5 h-5 " aria-hidden="true" />
          </button>

          {/* Notifications */}
          <div className="relative">
            <button onClick={() => setNotifOpen(p => !p)}
              aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              className="relative p-2 rounded-full transition-colors" style={{ color: 'var(--text-muted)' }}>
              <Bell className="w-5 h-5" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-mono font-bold" style={{ backgroundColor: 'var(--brand-gold)', color: 'var(--text-inverse)' }}>
                  {unreadCount}
                </span>
              )}
            </button>

            <AnimatePresence>
              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={{ duration: 0.18 }}
                    className="absolute right-0 top-12 w-80 sm:w-96 ds-notif-panel border rounded-2xl shadow-2xl z-50 overflow-hidden"
                  >
                    <div className="p-4 ds-notif-panel-header border-b flex items-center justify-between">
                      <span className="font-serif text-base font-bold" style={{ color: 'var(--text-primary)' }}>Notifications</span>
                      <div className="flex items-center gap-2">
                        {unreadCount > 0 && <Badge variant="gold">{unreadCount} new</Badge>}
                        <button onClick={() => setNotifOpen(false)} className="p-1 rounded-full transition-colors" style={{ color: 'var(--text-muted)' }}><X className="w-4 h-4 " aria-hidden="true" /></button>
                      </div>
                    </div>
                    <div className="max-h-96 overflow-y-auto divide-y ds-notif-item">
                      {notifications.slice(0, 8).map(n => (
                        <button key={n.id}
                          onClick={() => { onMarkRead(n.id); setNotifOpen(false); setActiveTab(n.module); }}
                          className="w-full text-left px-4 py-3.5 ds-notif-item transition-colors flex gap-3"
                          style={{ backgroundColor: !n.read ? 'var(--hover-overlay)' : 'transparent' }}>
                          <div className="mt-0.5 w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: n.read ? 'var(--text-faint)' : n.type === 'alert' || n.type === 'warning' ? 'var(--status-warning)' : 'var(--brand-gold)' }} />
                          <div className="min-w-0">
                            <p className="font-sans text-xs font-semibold ds-notif-title" style={{ opacity: n.read ? 0.6 : 1 }}>{n.title}</p>
                            <p className="font-sans text-xs ds-notif-meta leading-relaxed mt-0.5 line-clamp-2">{n.message}</p>
                            <p className="font-mono text-[10px] ds-notif-meta mt-1 opacity-50">{n.timestamp}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                    <div className="p-3 ds-notif-panel-header border-t">
                      <button onClick={() => { setActiveTab('notifications'); setNotifOpen(false); }} className="w-full text-center font-sans text-xs hover:underline" style={{ color: 'var(--brand-gold)' }}>
                        View all notifications
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

          {/* Theme Toggle */}
          <ThemeToggle />

          {/* Role Switcher — HOD ⇄ Instructor for users holding both roles */}
          {availableRoles && onSwitchRole && (
            <RoleSwitcher current="DEPARTMENT_HEAD" roles={availableRoles} switching={switchingRole ?? null}
              onSwitch={r => onSwitchRole(r)} />
          )}

          {/* Avatar & Profile Menu */}
          <div className="relative">
            <button
              onClick={() => setProfileMenuOpen(p => !p)}
              className="flex items-center gap-2.5 pl-2 border-l border-(--border-default) focus:outline-none group"
              aria-label="Account menu"
            >
              <div className="w-9 h-9 rounded-full overflow-hidden border-2 transition-colors group-hover:border-[var(--brand-gold)] shrink-0" style={{ borderColor: 'var(--accent-gold-border)' }}>
                <img src={profile.avatar} alt={profile.name} className="w-full h-full object-cover" />
              </div>
              <div className="hidden lg:block text-left text-xs leading-none">
                <p className="font-semibold text-(--text-primary) truncate max-w-[120px]">{profile.name}</p>
                <span className="text-[9px] font-mono text-(--brand-gold) uppercase block mt-1">Dept Head</span>
              </div>
            </button>

            <AnimatePresence>
              {profileMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileMenuOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={{ duration: 0.18 }}
                    className="absolute right-0 top-12 w-56 bg-(--bg-modal) border border-(--border-default) rounded-2xl shadow-2xl z-50 p-2 space-y-1 font-sans"
                  >
                    <div className="px-3 py-2 border-b border-(--border-subtle)">
                      <p className="font-serif text-sm font-bold text-(--text-primary) truncate">{profile.name}</p>
                      <p className="font-mono text-[10px] text-(--text-muted) truncate mt-0.5">{profile.department}</p>
                    </div>

                    <button
                      onClick={() => { setActiveTab('settings'); setProfileMenuOpen(false); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-(--text-primary) hover:bg-(--hover-overlay) transition-colors text-left"
                    >
                      <Settings className="w-4 h-4 text-(--brand-gold)" />
                      <span>Settings & Preferences</span>
                    </button>

                    {onLogout && (
                      <button
                        onClick={() => { setProfileMenuOpen(false); onLogout(); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-(--status-danger) hover:bg-(--status-danger-bg) transition-colors text-left"
                      >
                        <LogOut className="w-4 h-4 text-(--status-danger)" />
                        <span>Sign Out</span>
                      </button>
                    )}

                    {/* Role switcher — shown when user also has Instructor role */}
                    {availableRoles?.includes('INSTRUCTOR') && onSwitchRole && (
                      <>
                        <div className="border-t border-(--border-subtle) my-1" />
                        <button
                          onClick={() => { setProfileMenuOpen(false); onSwitchRole('INSTRUCTOR'); }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium hover:bg-(--hover-overlay) transition-colors text-left"
                          style={{ color: '#6366f1' }}
                        >
                          <ArrowLeftRight className="w-4 h-4" />
                          <span>Switch to Instructor Portal</span>
                        </button>
                      </>
                    )}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

        </div>
      </div>
    </header>
  );
};
