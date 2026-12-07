'use client';

/**
 * RoleSwitcher — segmented "HOD | Instructor" pill shown in the header of both
 * portals when the user holds both roles, plus the full-screen transition shown
 * while the switch happens.
 */

import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Briefcase, GraduationCap, Loader2 } from 'lucide-react';
import { ROLE_PORTAL_LABEL, type SwitchableRole } from '@/src/hooks/useRoleSwitch';

const OPTIONS: { role: SwitchableRole; short: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { role: 'DEPARTMENT_HEAD', short: 'HOD',        icon: Briefcase },
  { role: 'INSTRUCTOR',      short: 'Instructor', icon: GraduationCap },
];

interface RoleSwitcherProps {
  current:   SwitchableRole;
  roles:     string[];
  switching: SwitchableRole | null;
  onSwitch:  (role: SwitchableRole) => void;
}

export function RoleSwitcher({ current, roles, switching, onSwitch }: RoleSwitcherProps) {
  // Only for users who hold both roles.
  if (!OPTIONS.every(o => roles.includes(o.role))) return null;

  return (
    <div role="radiogroup" aria-label="Switch portal"
      className="relative flex items-center p-0.5 rounded-xl border"
      style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
      {OPTIONS.map(({ role, short, icon: Icon }) => {
        const active = role === current;
        return (
          <button
            key={role}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={active || !!switching}
            onClick={() => onSwitch(role)}
            title={active ? `You are in the ${ROLE_PORTAL_LABEL[role]} portal` : `Switch to the ${ROLE_PORTAL_LABEL[role]} portal`}
            className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:cursor-default"
            style={{ color: active ? 'var(--text-inverse)' : 'var(--text-muted)' }}
          >
            {active && (
              <motion.span layoutId="role-switcher-pill" className="absolute inset-0 rounded-lg"
                style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))' }}
                transition={{ type: 'spring', stiffness: 400, damping: 32 }} />
            )}
            <span className="relative flex items-center gap-1.5">
              {switching === role ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{short}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Full-screen fade shown from the click until the other portal has loaded. */
export function RoleSwitchOverlay({ switching }: { switching: SwitchableRole | null }) {
  return (
    <AnimatePresence>
      {switching && (
        <motion.div
          key="role-switch-overlay"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 backdrop-blur-md"
          style={{ backgroundColor: 'color-mix(in srgb, var(--bg-base) 85%, transparent)' }}
          role="status" aria-live="polite"
        >
          <motion.div
            initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="w-16 h-16 rounded-2xl flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-gold-subtle)', border: '1px solid var(--accent-gold-border)' }}
          >
            {switching === 'INSTRUCTOR'
              ? <GraduationCap className="w-8 h-8" style={{ color: 'var(--brand-gold)' } as React.CSSProperties} />
              : <Briefcase className="w-8 h-8" style={{ color: 'var(--brand-gold)' } as React.CSSProperties} />}
          </motion.div>
          <div className="text-center">
            <p className="font-serif text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              Switching to {ROLE_PORTAL_LABEL[switching]} portal
            </p>
            <p className="text-xs font-sans mt-1 flex items-center justify-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading your workspace…
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
