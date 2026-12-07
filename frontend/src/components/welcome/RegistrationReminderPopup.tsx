'use client';

/**
 * Registration Reminder Popup
 * ─────────────────────────────────────────────────────────────────────────────
 * Forced popup on /welcome while the student has an unread registration
 * reminder from the Registrar ("Notify" in Registrar → Onboardings).
 *
 * • Opens on page load and instantly when the reminder arrives (socket push).
 * • Keeps reappearing on every visit until the student has finished the
 *   registration steps (fee paid + department selected) AND their profile is
 *   100% complete; the reminder is then marked read automatically.
 * • Used on /welcome (applicants) and the student dashboard (admitted students).
 * • "Remind me later" only hides it for the current page view.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { BellRing, ArrowRight, Clock, CheckCircle2, Circle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useSocket } from '@/src/context/SocketContext';

const REMINDER_TYPE = 'REGISTRATION_REMINDER';

interface ReminderNotification {
  id:        string;
  title:     string;
  message:   string;
  type:      string;
  createdAt: string;
  isRead:    boolean;
}

interface Prereqs {
  feePaid:                  boolean;
  departmentSelected:       boolean;
  paymentVerifiedByFinance: boolean;
  fullyApproved:            boolean;
}

interface RegistrationReminderPopupProps {
  userId:            string;
  fullName:          string;
  /** 0–100, from the student's account */
  profileCompletion: number;
  /** Where "Finish My Profile" goes. Defaults to the registration flow. */
  onFinish?:         () => void;
}

export function RegistrationReminderPopup({ fullName, profileCompletion, onFinish }: RegistrationReminderPopupProps) {
  const router = useRouter();
  const { onNotification } = useSocket();
  const [reminder, setReminder] = useState<ReminderNotification | null>(null);
  const [prereqs, setPrereqs]   = useState<Prereqs | null>(null);
  const [hidden, setHidden]     = useState(false);

  const markRead = (id: string) =>
    fetch(`/api/notifications/${id}/read`, { method: 'POST', credentials: 'include' }).catch(() => {});

  const load = useCallback(async () => {
    try {
      const [notifRes, prereqRes] = await Promise.all([
        fetch('/api/notifications?unreadOnly=true&limit=50', { credentials: 'include' }),
        fetch('/api/student/onboarding/prereqs', { credentials: 'include' }),
      ]);
      if (!notifRes.ok || !prereqRes.ok) return;

      const { notifications = [] } = await notifRes.json() as { notifications?: ReminderNotification[] };
      const status = await prereqRes.json() as Prereqs;
      const latest = notifications.find(n => !n.isRead && n.type === REMINDER_TYPE) ?? null;

      // Everything done → the reminder has served its purpose.
      const registrationDone = status.fullyApproved || (status.feePaid && status.departmentSelected);
      if (latest && registrationDone && profileCompletion >= 100) {
        notifications.filter(n => !n.isRead && n.type === REMINDER_TYPE).forEach(n => markRead(n.id));
        setReminder(null);
        return;
      }
      setPrereqs(status);
      setReminder(latest);
    } catch (error) {
      console.error('[RegistrationReminderPopup] Failed to load reminder:', error);
    }
  }, [profileCompletion]);

  // On mount, and whenever the student returns to the tab
  useEffect(() => {
    load();
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  // Live: the registrar just pressed "Notify"
  useEffect(() => onNotification(e => {
    if (e.type === REMINDER_TYPE) { setHidden(false); load(); }
  }), [onNotification, load]);

  if (!reminder || !prereqs || hidden) return null;

  const firstName = fullName.split(' ')[0] || 'Student';
  const steps = [
    { done: profileCompletion >= 100,     label: profileCompletion >= 100 ? 'Profile information completed' : `Finish your profile (${profileCompletion}% complete)` },
    { done: prereqs.departmentSelected,   label: 'Select your program and department' },
    { done: prereqs.feePaid,              label: 'Pay the registration fee and upload the receipt' },
  ];

  return (
    <AnimatePresence>
      <motion.div
        key="registration-reminder"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        role="alertdialog" aria-modal="true" aria-labelledby="registrar-reminder-title"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl"
          style={{ backgroundColor: 'var(--bg-base)', border: '1px solid var(--accent-gold-border)' }}
        >
          <div className="h-1 w-full" style={{ background: 'linear-gradient(90deg, var(--brand-gold-dark), var(--brand-gold))' }} />

          <div className="p-6 sm:p-8 space-y-5">
            {/* Icon */}
            <motion.div
              initial={{ rotate: -15, scale: 0.8 }} animate={{ rotate: [0, -12, 12, -8, 8, 0], scale: 1 }}
              transition={{ duration: 0.9, delay: 0.15 }}
              className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center"
              style={{ backgroundColor: 'var(--accent-gold-subtle)', border: '1px solid var(--accent-gold-border)' }}
            >
              <BellRing className="w-8 h-8" style={{ color: 'var(--brand-gold)' }} />
            </motion.div>

            {/* Headline */}
            <div className="text-center space-y-2">
              <p className="text-[10px] font-mono font-bold uppercase tracking-widest" style={{ color: 'var(--brand-gold)' }}>
                Message from the Registrar
              </p>
              <h2 id="registrar-reminder-title" className="font-serif text-xl sm:text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
                The Registrar notified you to finish your profile
              </h2>
              <p className="text-sm font-sans" style={{ color: 'var(--text-muted)' }}>
                Hi {firstName}, please complete the remaining steps so your admission can be processed.
              </p>
            </div>

            {/* Registrar's message */}
            <div
              className="rounded-2xl p-4 text-sm font-sans leading-relaxed"
              style={{ backgroundColor: 'var(--hover-overlay)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              {reminder.message}
            </div>

            {/* Checklist */}
            <ul className="space-y-2">
              {steps.map(step => (
                <li key={step.label} className="flex items-center gap-2.5 text-sm font-sans"
                  style={{ color: step.done ? 'var(--text-faint)' : 'var(--text-secondary)' }}>
                  {step.done
                    ? <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--status-success)' }} />
                    : <Circle className="w-4 h-4 shrink-0" style={{ color: 'var(--brand-gold)' }} />}
                  <span className={step.done ? 'line-through' : ''}>{step.label}</span>
                </li>
              ))}
            </ul>

            <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--text-faint)' }}>
              <Clock className="w-3.5 h-3.5" />
              Sent {new Date(reminder.createdAt).toLocaleString()}
            </div>

            {/* Actions */}
            <div className="flex flex-col gap-2 pt-1">
              <button
                onClick={() => { setHidden(true); (onFinish ?? (() => router.push('/onboarding/about')))(); }}
                autoFocus
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold transition-all hover:opacity-90 active:scale-[0.98]"
                style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}
              >
                Finish My Profile <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => setHidden(true)}
                className="w-full px-4 py-2 rounded-xl text-xs font-semibold transition-colors hover:bg-(--hover-overlay)"
                style={{ color: 'var(--text-muted)' }}
              >
                Remind me later
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
