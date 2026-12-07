/** Dashboard home for each staff role. Students are routed separately (profile/onboarding aware). */
export const STAFF_DASHBOARD: Record<string, string> = {
  INSTRUCTOR:      '/dashboard/instructor',
  DEPARTMENT_HEAD: '/dashboard/department-head',
  HR_OFFICER:      '/dashboard/hr',
  FINANCE_OFFICER: '/dashboard/finance-officer',
  REGISTRAR:       '/dashboard/registrar',
  ADMIN:           '/dashboard/admin',
  SUPER_ADMIN:     '/dashboard/admin',
};

/**
 * A `?redirect=` value is only followed when it is a path on this site:
 * starts with a single "/", no scheme, no protocol-relative "//" or "/\".
 * Anything else returns null (fall back to the normal dashboard).
 */
export function safeRedirectPath(value: string | null | undefined): string | null {
  if (!value) return null;
  let path: string;
  try { path = decodeURIComponent(value); } catch { return null; }
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return null;
  if (/[\u0000-\u001f]/.test(path) || /^\/*[a-z][a-z0-9+.-]*:/i.test(path)) return null;
  if (path.startsWith('/signin') || path.startsWith('/api/')) return null;
  return path;
}
