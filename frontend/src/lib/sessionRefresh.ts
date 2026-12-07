/**
 * The one place the browser refreshes the session.
 *
 * The backend rotates the refresh token on every call and revokes the session
 * if an old token is reused — so two refreshes racing (two API clients, or two
 * tabs) could sign the user out. Everything goes through refreshSession(),
 * which runs at most one refresh at a time: in this tab via a shared promise,
 * across tabs via the Web Locks API, and skips the call if another tab
 * refreshed a moment ago.
 */

export interface RefreshOutcome {
  ok:     boolean;
  /** HTTP status; 0 = network error / no answer */
  status: number;
  sessionExpiresAt?: string;
}

const LAST_KEY    = 'hc:session-refreshed-at';
const EXPIRES_KEY = 'hc:session-expires-at';
const RECENT_MS   = 15_000;

let inFlight: Promise<RefreshOutcome> | null = null;

async function doRefresh(): Promise<RefreshOutcome> {
  // Another tab refreshed seconds ago: its new cookies are already ours.
  const last = Number(localStorage.getItem(LAST_KEY) ?? 0);
  if (Date.now() - last < RECENT_MS) return { ok: true, status: 200, sessionExpiresAt: localStorage.getItem(EXPIRES_KEY) ?? undefined };

  try {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
    const data = await res.json().catch(() => ({})) as { sessionExpiresAt?: string };
    if (res.ok) {
      localStorage.setItem(LAST_KEY, String(Date.now()));
      if (data.sessionExpiresAt) localStorage.setItem(EXPIRES_KEY, data.sessionExpiresAt);
    }
    return { ok: res.ok, status: res.status, sessionExpiresAt: data.sessionExpiresAt };
  } catch {
    return { ok: false, status: 0 };
  }
}

export function refreshSession(): Promise<RefreshOutcome> {
  if (typeof window === 'undefined') return Promise.resolve({ ok: false, status: 0 });
  inFlight ??= (async () => {
    const locks = (navigator as Navigator & { locks?: { request: <T>(name: string, cb: () => Promise<T>) => Promise<T> } }).locks;
    return locks ? locks.request('hc-session-refresh', doRefresh) : doRefresh();
  })().finally(() => { inFlight = null; });
  return inFlight;
}

/** Convenience for API clients that only need yes/no. */
export const tryRefreshSession = async (): Promise<boolean> => (await refreshSession()).ok;

/** When the server says the session ends (from the last successful refresh), or null. */
export function sessionExpiresAt(): Date | null {
  if (typeof window === 'undefined') return null;
  const v = localStorage.getItem(EXPIRES_KEY);
  return v ? new Date(v) : null;
}
