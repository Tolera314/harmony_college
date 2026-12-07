'use client';

/**
 * useRoleSwitch — multi-role users (e.g. a Head of Department who also teaches)
 * move between their portals without signing out.
 *
 * • Loads the user's authorized roles once from /api/auth/me.
 * • `switchTo(role)` calls POST /api/auth/switch-role (re-issues the access
 *   token for that role) and then opens the target portal.
 * • `switching` holds the role being switched to, so the UI can show the
 *   transition overlay until the next portal has loaded.
 */

import { useCallback, useEffect, useState } from 'react';

export type SwitchableRole = 'DEPARTMENT_HEAD' | 'INSTRUCTOR';

export const ROLE_PORTAL_LABEL: Record<SwitchableRole, string> = {
  DEPARTMENT_HEAD: 'Department Head',
  INSTRUCTOR:      'Instructor',
};

export function useRoleSwitch() {
  const [roles, setRoles]         = useState<string[]>([]);
  const [switching, setSwitching] = useState<SwitchableRole | null>(null);
  const [error, setError]         = useState<string | null>(null);

  /** Re-read the roles — call after a role is granted (e.g. HOD "Assign Myself"). */
  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      setRoles(d.availableRoles ?? d.user?.roles ?? []);
    } catch { /* keep current roles */ }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const switchTo = useCallback(async (role: SwitchableRole) => {
    if (switching) return;
    setSwitching(role);
    setError(null);
    try {
      const res  = await fetch('/api/auth/switch-role', {
        method:      'POST',
        credentials: 'include',
        headers:     { 'Content-Type': 'application/json' },
        body:        JSON.stringify({ role }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not switch role.');
      // Full navigation so every context (socket, notifications) reconnects
      // under the new role; the overlay stays up until the new page paints.
      window.location.assign(data.targetUrl);
    } catch (e) {
      setSwitching(null);
      setError(e instanceof Error ? e.message : 'Could not switch role.');
    }
  }, [switching]);

  return { roles, switching, switchTo, refresh, error, clearError: () => setError(null) };
}
