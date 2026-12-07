'use client';

/**
 * Shown after a staff member accepts an invitation that was shared as a copied
 * link. The account exists but stays inactive until the invitee opens the
 * verification email sent to their assigned address (reuses /verify-email).
 */

import React, { useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { MailCheck, RotateCw } from 'lucide-react';

interface Props {
  userId: string;
  email:  string;
}

export function InvitationEmailVerificationCard({ userId, email }: Props) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice]   = useState<{ ok: boolean; text: string } | null>(null);

  const resend = async () => {
    setSending(true);
    setNotice(null);
    try {
      const res  = await fetch('/api/auth/verify/resend', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ userId, type: 'email' }),
      });
      const data = await res.json().catch(() => ({}));
      setNotice(res.ok
        ? { ok: true,  text: `A new verification link was sent to ${email}.` }
        : { ok: false, text: data.error ?? 'Could not resend the verification email.' });
    } catch {
      setNotice({ ok: false, text: 'Could not reach the server. Please try again.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="theme-on-dark min-h-screen bg-[#0F0F10] flex items-center justify-center p-4 font-sans">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-[#18181B] border border-(--brand-gold)/30 rounded-2xl p-8 max-w-md w-full text-center space-y-5 shadow-2xl"
      >
        <div className="w-16 h-16 rounded-full bg-(--brand-gold)/10 border border-(--brand-gold)/30 flex items-center justify-center text-(--brand-gold) mx-auto">
          <MailCheck className="w-8 h-8" />
        </div>
        <div>
          <h2 className="font-serif text-2xl font-bold text-white">Verify Your Email</h2>
          <p className="text-zinc-400 text-sm mt-2 leading-relaxed">
            Your account has been created. To activate it, open the verification link we sent to{' '}
            <span className="font-mono text-zinc-200">{email}</span>.
          </p>
        </div>

        {notice && (
          <p className={`text-xs rounded-lg px-3 py-2 border ${notice.ok
            ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20'
            : 'text-rose-300 bg-rose-500/10 border-rose-500/20'}`}
          >
            {notice.text}
          </p>
        )}

        <button
          type="button"
          onClick={resend}
          disabled={sending}
          className="w-full py-3 border border-white/10 text-zinc-200 font-semibold rounded-lg text-sm hover:bg-white/5 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <RotateCw className={`w-4 h-4 ${sending ? 'animate-spin' : ''}`} />
          {sending ? 'Sending…' : 'Resend Verification Email'}
        </button>
        <Link href="/signin" className="block text-xs text-zinc-500 hover:text-(--brand-gold) transition-colors">
          Already verified? Sign in
        </Link>
      </motion.div>
    </div>
  );
}
