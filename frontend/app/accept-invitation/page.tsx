'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { InvitationEmailVerificationCard } from '@/src/components/onboarding/InvitationEmailVerificationCard';
import { GraduationCap, CheckCircle2, AlertCircle, Lock, Eye, EyeOff, Building2, User, Mail, ShieldAlert, ArrowRight, Clock } from 'lucide-react';

interface InvitationValidation {
  isValid:        boolean;
  reason?:        string;
  id?:            string;
  fullName?:      string;
  email?:         string;
  role?:          string;
  departmentName?: string;
  departmentCode?: string;
  expiresAt?:     string;
}

const ROLE_DISPLAY: Record<string, string> = {
  SUPER_ADMIN:     'Super Administrator',
  ADMIN:           'Administrator',
  REGISTRAR:       'Registrar Officer',
  FINANCE_OFFICER: 'Finance Officer',
  HR_OFFICER:      'HR Officer',
  DEPARTMENT_HEAD: 'Department Head',
  INSTRUCTOR:      'Faculty Instructor',
};

function AcceptInvitationContent() {
  const searchParams = useSearchParams();
  const router       = useRouter();
  const token        = searchParams.get('token');

  const [loading, setLoading]       = useState(true);
  const [invState, setInvState]     = useState<InvitationValidation | null>(null);
  const [password, setPassword]     = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass]     = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg]     = useState('');
  const [success, setSuccess]       = useState(false);
  const [redirectUrl, setRedirectUrl] = useState('');
  const [pendingVerification, setPendingVerification] = useState<{ userId: string; email: string } | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setInvState({ isValid: false, reason: 'INVALID_TOKEN' });
      return;
    }

    async function validateToken() {
      try {
        const res = await fetch(`/api/auth/invitations/validate?token=${encodeURIComponent(token!)}`);
        const data = await res.json();
        setInvState(data);
      } catch {
        setInvState({ isValid: false, reason: 'SERVER_ERROR' });
      } finally {
        setLoading(false);
      }
    }

    validateToken();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setErrorMsg('Password must contain at least one letter and one number.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setErrorMsg('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/invitations/accept', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ token, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to complete account registration.');
      }

      // Invitations shared as a copied link must verify the assigned email first.
      if (data.requiresEmailVerification) {
        setPendingVerification({ userId: data.user.id, email: data.user.email });
        return;
      }

      setSuccess(true);
      setRedirectUrl(data.redirectUrl ?? '/signin');

      // Auto redirect after 3 seconds
      setTimeout(() => {
        router.push(data.redirectUrl ?? '/signin');
      }, 3000);
    } catch (err: any) {
      setErrorMsg(err.message ?? 'An unexpected error occurred.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="theme-on-dark min-h-screen bg-[#0F0F10] flex items-center justify-center p-4 font-sans">
        <div className="bg-[#18181B] border border-white/10 rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <div className="w-12 h-12 border-2 border-[#E9C349] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-zinc-400 text-sm">Verifying invitation token...</p>
        </div>
      </div>
    );
  }

  if (pendingVerification) {
    return <InvitationEmailVerificationCard userId={pendingVerification.userId} email={pendingVerification.email} />;
  }

  if (success) {
    return (
      <div className="theme-on-dark min-h-screen bg-[#0F0F10] flex items-center justify-center p-4 font-sans">
        <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#18181B] border border-emerald-500/20 rounded-2xl p-8 max-w-md w-full text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <h2 className="font-serif text-2xl font-bold text-white">Account Created!</h2>
            <p className="text-zinc-400 text-sm mt-2">Welcome to Harmony College. Your staff account is active.</p>
          </div>
          <button
            onClick={() => router.push(redirectUrl || '/signin')}
            className="w-full py-3 bg-(--brand-gold) text-[#0F0F10] font-bold rounded-lg text-sm hover:bg-[#f0cf60] transition-colors flex items-center justify-center gap-2"
          >
            Go to Dashboard <ArrowRight className="w-4 h-4" />
          </button>
        </motion.div>
      </div>
    );
  }

  if (!invState?.isValid) {
    const reason = invState?.reason;

    let title = 'Invalid Invitation';
    let description = 'This invitation token is invalid or does not exist.';

    if (reason === 'EXPIRED') {
      title = 'Invitation Expired';
      description = `The invitation for ${invState?.email ?? 'this account'} has expired. Please request a new invitation from your administrator.`;
    } else if (reason === 'REVOKED') {
      title = 'Invitation Revoked';
      description = 'This invitation has been revoked by an administrator. Please contact your department or administrator.';
    } else if (reason === 'ALREADY_ACCEPTED') {
      title = 'Invitation Already Accepted';
      description = `The invitation for ${invState?.email ?? 'this account'} has already been accepted and activated. You can sign in using your email and password.`;
    }

    return (
      <div className="theme-on-dark min-h-screen bg-[#0F0F10] flex items-center justify-center p-4 font-sans">
        <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-[#18181B] border border-rose-500/20 rounded-2xl p-8 max-w-md w-full text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-bold text-white">{title}</h2>
            <p className="text-zinc-400 text-xs mt-2 leading-relaxed">{description}</p>
          </div>
          <button
            onClick={() => router.push('/signin')}
            className="w-full py-2.5 bg-zinc-800 text-zinc-200 hover:text-white font-semibold rounded-lg text-xs transition-colors"
          >
            Go to Sign In Page
          </button>
        </motion.div>
      </div>
    );
  }

  const roleText = ROLE_DISPLAY[invState.role ?? ''] ?? invState.role;

  return (
    <div className="theme-on-dark min-h-screen bg-[#0F0F10] flex flex-col justify-center items-center p-4 font-sans text-white">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md space-y-6">
        
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="w-16 h-16 mx-auto rounded-full overflow-hidden border-2 border-[#E9C349]/80 p-0.5 bg-black shadow-xl">
            <img src="/logo2.jpg" alt="Harmony College" className="w-full h-full object-cover rounded-full" />
          </div>
          <div>
            <h1 className="font-serif text-2xl font-bold text-white tracking-wide">Harmony College</h1>
            <p className="text-xs uppercase font-mono tracking-widest text-[#E9C349] font-semibold mt-0.5">
              Faculty &amp; Staff Account Activation
            </p>
          </div>
        </div>

        {/* Invited Info Box */}
        <div className="bg-[#18181B] border border-zinc-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-3 pb-3 border-b border-zinc-800/80">
            <div className="w-10 h-10 rounded-xl bg-[#E9C349]/10 border border-[#E9C349]/20 flex items-center justify-center text-[#E9C349] font-bold text-lg font-serif shrink-0">
              {invState.fullName?.charAt(0)}
            </div>
            <div>
              <p className="font-semibold text-sm text-white">{invState.fullName}</p>
              <p className="text-zinc-400 text-xs font-mono">{invState.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800">
              <span className="text-zinc-500 text-[10px] uppercase font-mono block">Assigned Role</span>
              <span className="text-[#E9C349] font-semibold mt-0.5 block truncate">{roleText}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800">
              <span className="text-zinc-500 text-[10px] uppercase font-mono block">Department</span>
              <span className="text-zinc-200 font-semibold mt-0.5 block truncate">{invState.departmentName}</span>
            </div>
          </div>
        </div>

        {/* Password Form */}
        <form onSubmit={handleSubmit} className="bg-[#18181B] border border-zinc-800 rounded-2xl p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300">Create Password</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 8 chars (letters & numbers)"
                className="w-full px-3.5 py-2.5 pr-10 bg-zinc-900 border border-zinc-700/80 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#E9C349]"
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300">Confirm Password</label>
            <input
              type={showPass ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="w-full px-3.5 py-2.5 bg-zinc-900 border border-zinc-700/80 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#E9C349]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 bg-(--brand-gold) text-[#0F0F10] font-bold rounded-lg text-xs hover:bg-[#f0cf60] transition-colors disabled:opacity-50 mt-2"
          >
            {submitting ? 'Creating Account...' : 'Activate Account & Sign In'}
          </button>
        </form>

      </motion.div>
    </div>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={
      <div className="theme-on-dark min-h-screen bg-[#0F0F10] flex items-center justify-center p-4 font-sans text-white">
        <p className="text-xs text-zinc-400">Loading invitation page...</p>
      </div>
    }>
      <AcceptInvitationContent />
    </Suspense>
  );
}
