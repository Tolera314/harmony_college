'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import { Mail, Lock, GraduationCap, Users, BookOpen, EyeOff, Eye, ArrowRight } from 'lucide-react';
import Link from 'next/link';

// ── Dev-only quick login ──────────────────────────────────────────────────────
// Shown only under `npm run dev` AND when NEXT_PUBLIC_DEV_LOGIN_PASSWORD is set in
// frontend/.env.local (git-ignored). The password is never stored in the code, and
// production builds (NODE_ENV=production) drop this panel entirely.
const DEV_LOGIN_PASSWORD =
  process.env.NODE_ENV === 'development' ? process.env.NEXT_PUBLIC_DEV_LOGIN_PASSWORD ?? '' : '';

const DEV_ACCOUNTS: { label: string; email: string }[] = [
  { label: 'Super Admin',     email: 'superadmin@test.local' },
  { label: 'Admin',           email: 'admin@test.local' },
  { label: 'Registrar',       email: 'registrar@test.local' },
  { label: 'Finance Officer', email: 'finance@test.local' },
  { label: 'HR Officer',      email: 'hr@test.local' },
  { label: 'Department Head', email: 'departmenthead@test.local' },
  { label: 'Instructor',      email: 'instructor@test.local' },
  { label: 'Student',         email: 'student@test.local' },
];

export default function SignInPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [isHoveringBtn, setIsHoveringBtn] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Controlled form state — no DOM reads
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('error');
    if (err) {
      setErrorMsg(decodeURIComponent(err));
    }
  }, []);

  const [devLoginEmail, setDevLoginEmail] = useState<string | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    await signInWith(email, password);
  };

  const handleDevLogin = async (devEmail: string) => {
    setDevLoginEmail(devEmail);
    await signInWith(devEmail, DEV_LOGIN_PASSWORD);
    setDevLoginEmail(null);
  };

  const signInWith = async (identifier: string, pwd: string) => {
    setIsLoading(true);
    setErrorMsg('');

    try {
      const res = await fetch('/api/auth/login', {
        method:      'POST',
        headers:     { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier, password: pwd }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.code === 'PENDING_VERIFICATION' && data.userId) {
          window.location.href = '/welcome';
          return;
        }
        const msg: string = data.error ?? 'Sign in failed.';
        setErrorMsg(msg);
        return;
      }

      // Multi-role: if user has more than one role, let them pick which portal to enter
      if (data.requiresRoleSelection && Array.isArray(data.availableRoles) && data.availableRoles.length > 1) {
        const rolesParam = encodeURIComponent(JSON.stringify(data.availableRoles));
        window.location.href = `/select-role?roles=${rolesParam}`;
        return;
      }

      const { role, profileCompleted } = data.user as {
        role: string;
        profileCompleted: boolean;
      };

      if (role === 'STUDENT') {
        if (profileCompleted) {
          window.location.href = '/dashboard/student';
          return;
        }
        // profileCompleted in the JWT/DB may be stale for students who were approved
        // before this code was deployed. Fall back to checking the real-time
        // dual-approval status via the prereqs endpoint.
        try {
          const prereqRes = await fetch('/api/student/onboarding/prereqs', { credentials: 'include' });
          if (prereqRes.ok) {
            const prereqs = await prereqRes.json();
            // fullyApproved = Finance verified AND Registrar approved
            if (prereqs.fullyApproved) {
              window.location.href = '/dashboard/student';
              return;
            }
          }
        } catch { /* fall through to /welcome */ }
        window.location.href = '/welcome';
        return;
      }

      const dashMap: Record<string, string> = {
        INSTRUCTOR:      '/dashboard/instructor',
        DEPARTMENT_HEAD: '/dashboard/department-head',
        HR_OFFICER:      '/dashboard/hr',
        FINANCE_OFFICER: '/dashboard/finance-officer',
        REGISTRAR:       '/dashboard/registrar',
        ADMIN:           '/dashboard/admin',
        SUPER_ADMIN:     '/dashboard/admin',
      };
      window.location.href = dashMap[role] ?? '/dashboard/student';
    } catch {
      setErrorMsg('Could not reach the server. Please check your connection.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="theme-on-dark h-screen w-full flex flex-col md:flex-row bg-[var(--bg-base)] text-white overflow-hidden font-sans relative">
      
      {/* LEFT SECTION (50%) */}
      <div className="relative w-full md:w-1/2 h-[35vh] md:h-full shrink-0 overflow-hidden">
        <Image
          src="/signin.png"
          alt="Harmony College Campus"
          fill
          priority
          className="object-cover"
          sizes="50vw"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0F0F10]/90 via-[#0F0F10]/50 to-[#0F0F10]/10" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F10] via-transparent to-transparent md:hidden" />
        
        <div className="absolute inset-0 flex flex-col justify-between p-8 md:p-12 z-10">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.2 }}
            className="max-w-xl mt-auto md:mt-0 md:pt-8"
          >
            <div className="inline-flex items-center gap-2 mb-4 bg-white/5 backdrop-blur-sm border border-[#D4AF37]/30 px-4 py-2 rounded-full">
              <Image
                src="/logo1.jpg"
                alt="Harmony College Logo"
                width={32}
                height={32}
                className="object-contain rounded-full"
              />
              <span className="uppercase tracking-widest text-[#D4AF37] text-xs font-bold font-mono">
                Harmony College
              </span>
            </div>
            <h1 className="text-4xl md:text-5xl font-serif font-semibold leading-tight mb-4 text-white drop-shadow-md">
              Empowering Future Leaders
            </h1>
            <p className="text-gray-300 text-sm md:text-base max-w-md font-sans leading-relaxed drop-shadow-sm hidden md:block">
              Access your academic journey through a secure digital campus designed for students, faculty, and staff.
            </p>
          </motion.div>

          {/* Stats Cards (Desktop Only) */}
          <div className="hidden md:flex gap-4 mt-8 pb-8">
            {[
              { label: 'Students', value: '500+', icon: Users },
              { label: 'Programs', value: '10+', icon: BookOpen },
              { label: 'Graduate Success', value: '90%', icon: GraduationCap },
            ].map((stat, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.4 + idx * 0.1 }}
                className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl p-5 flex-1 shadow-sm relative overflow-hidden group"
              >
                <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:opacity-20 transition-opacity">
                  <stat.icon className="w-10 h-10 text-white" />
                </div>
                <div className="text-2xl font-serif font-bold text-white mb-1">{stat.value}</div>
                <div className="text-[10px] text-gray-300 font-sans tracking-wide uppercase">{stat.label}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* RIGHT SECTION (50%) */}
      <div className="w-full md:w-1/2 h-full bg-gradient-to-br from-[#0F0F10] via-[#1A1A1D] to-[#252528] flex p-6 md:p-12 relative overflow-y-auto">
        
        {/* Glowing background decor */}
        <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
          <div className="absolute top-[-10%] right-[-5%] w-[40vw] h-[40vw] bg-[#D4AF37]/5 rounded-full blur-[100px]" />
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="m-auto w-full max-w-lg bg-[var(--bg-base)]/60 backdrop-blur-2xl rounded-2xl border border-[#D4AF37]/30 p-8 shadow-2xl z-10"
        >
          {/* Header */}
          <div className="flex flex-col items-center mb-8 text-center">
            <div className="mb-4">
              <Image
                src="/logo2.jpg" 
                alt="Harmony College Logo" 
                width={80}
                height={80}
                className="object-contain"
              />
            </div>
            <h2 className="text-2xl font-serif font-semibold text-white mb-2">Welcome Back</h2>
            <p className="text-gray-400 text-sm font-sans">Sign in to continue to your academic portal.</p>
          </div>

          {/* Form */}
          <form onSubmit={handleSignIn} className="space-y-5">
            {errorMsg && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl p-3 text-center">
                {errorMsg}
              </div>
            )}
            <div className="relative group">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500 group-focus-within:text-[#D4AF37] transition-colors" />
              <input 
                type="text"
                id="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-xl py-3.5 pl-12 pr-4 text-white text-sm focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] transition-all peer placeholder-transparent"
                placeholder="Email or Phone Number"
                autoComplete="username"
              />
              <label htmlFor="email" className="absolute left-12 -top-2.5 bg-[var(--bg-base)] px-1 text-xs text-gray-500 peer-focus:text-[#D4AF37] transition-all peer-placeholder-shown:top-3.5 peer-placeholder-shown:text-sm peer-focus:-top-2.5 peer-focus:text-xs">
                Email or Phone Number
              </label>
            </div>

            <div className="relative group">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500 group-focus-within:text-[#D4AF37] transition-colors" />
              <input 
                type={showPassword ? "text" : "password"} 
                id="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-xl py-3.5 pl-12 pr-12 text-white text-sm focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] transition-all peer placeholder-transparent"
                placeholder="Password"
              />
              <label htmlFor="password" className="absolute left-12 -top-2.5 bg-[var(--bg-base)] px-1 text-xs text-gray-500 peer-focus:text-[#D4AF37] transition-all peer-placeholder-shown:top-3.5 peer-placeholder-shown:text-sm peer-focus:-top-2.5 peer-focus:text-xs">
                Password
              </label>
              <button 
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>

            <div className="flex items-center justify-end pb-2">
              <a href="/forgot-password" className="text-xs text-[#D4AF37] hover:text-[#E9C349] transition-colors font-medium">
                Forgot Password?
              </a>
            </div>

            <motion.button
              onHoverStart={() => setIsHoveringBtn(true)}
              onHoverEnd={() => setIsHoveringBtn(false)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              className="w-full bg-gradient-to-r from-[#B49020] to-[#D4AF37] text-[#0F0F10] font-bold py-3.5 rounded-lg transition-all flex items-center justify-center gap-2 relative overflow-hidden"
              type="submit"
              disabled={isLoading}
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-[#0F0F10]/30 border-t-[#0F0F10] rounded-full animate-spin" role="status" aria-label="Signing in" />
              ) : (
                <>
                  <span className="text-sm">Sign In</span>
                  <motion.div animate={{ x: isHoveringBtn ? 5 : 0 }}>
                    <ArrowRight className="w-4 h-4" />
                  </motion.div>
                </>
              )}
            </motion.button>
          </form>

          {/* Divider */}
          <div className="flex items-center gap-3 my-6">
            <div className="h-[1px] flex-1 bg-white/10" />
            <span className="text-[10px] uppercase tracking-widest text-gray-500 font-mono">Or Continue With</span>
            <div className="h-[1px] flex-1 bg-white/10" />
          </div>

          {/* Social Logins */}
          <div className="grid grid-cols-2 gap-3 mb-6">
            <button
              type="button"
              onClick={() => { window.location.href = '/api/auth/oauth/google'; }}
              title="Sign in with Google"
              className="flex items-center justify-center py-2.5 border border-white/10 rounded-lg hover:bg-white/10 transition-all cursor-pointer shadow-sm hover:border-[#D4AF37]/50"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
              </svg>
            </button>
            <button
              type="button"
              onClick={() => { window.location.href = '/api/auth/oauth/facebook'; }}
              title="Sign in with Facebook"
              className="flex items-center justify-center py-2.5 border border-white/10 rounded-lg hover:bg-white/10 transition-all cursor-pointer shadow-sm hover:border-[#D4AF37]/50"
            >
              {/* Facebook Logo */}
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.532-4.697 1.312 0 2.686.235 2.686.235v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.265h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z" fill="#1877F2"/>
              </svg>
            </button>
          </div>

          {DEV_LOGIN_PASSWORD && (
            <div className="mb-6 rounded-xl border border-dashed border-[#D4AF37]/40 bg-[#D4AF37]/5 p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[10px] uppercase tracking-widest text-[#D4AF37] font-mono font-bold">
                  Dev quick login
                </span>
                <span className="text-[10px] text-gray-500 font-sans">Development only</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {DEV_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    title={acc.email}
                    disabled={isLoading}
                    onClick={() => handleDevLogin(acc.email)}
                    className="px-2 py-2 rounded-lg border border-white/10 bg-black/30 text-xs font-medium text-gray-200 hover:border-[#D4AF37]/60 hover:text-[#D4AF37] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {devLoginEmail === acc.email ? 'Signing in…' : acc.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="text-center text-sm text-gray-500 pt-3 pb-4 border-b border-white/5">
            Don't have an account? <Link href="/apply" className="text-[#D4AF37] hover:text-[#E9C349] transition-colors font-medium ml-1">Apply for Admission</Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
