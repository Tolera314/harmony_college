'use client';

/**
 * SessionKeeper — keeps people (especially students who check in daily)
 * signed in by refreshing the session:
 *   • when the app starts (never holding anything up for more than 4 s),
 *   • when the window regains focus, when the network comes back,
 *   • every hour, and whenever the session has less than 3 days left.
 *
 * It never signs anyone out. A network error or 5xx just waits for the next
 * trigger; only the server can end a session (e.g. the account was removed),
 * and it clears the cookies itself when it does.
 */

import { useEffect, useRef } from 'react';
import { refreshSession, sessionExpiresAt } from '@/src/lib/sessionRefresh';

const HOUR           = 60 * 60 * 1000;
const MIN_GAP_MS     = 5 * 60 * 1000;      // focus/online refreshes at most every 5 min
const THREE_DAYS_MS  = 3 * 24 * HOUR;
const START_WAIT_MS  = 4_000;
const CHECK_EVERY_MS = 10 * 60 * 1000;

export function SessionKeeper() {
  const lastRun  = useRef(0);
  const signedIn = useRef(true); // flips to false when the server says there is no session

  useEffect(() => {
    let stopped = false;

    const run = async (force = false) => {
      if (stopped || (!force && !signedIn.current)) return;
      if (!force && Date.now() - lastRun.current < MIN_GAP_MS) return;
      lastRun.current = Date.now();
      const out = await refreshSession();
      if (out.ok) signedIn.current = true;
      // 401/403 = no valid session (signed out, or account gone). Stop poking
      // the server until the next page load; never redirect from here.
      else if (out.status === 401 || out.status === 403) signedIn.current = false;
      // 0 / 429 / 5xx: temporary — the next trigger tries again.
    };

    // App start: refresh, but don't let a slow network hold anything up.
    Promise.race([run(true), new Promise(r => setTimeout(r, START_WAIT_MS))]);

    const onFocus  = () => run();
    const onOnline = () => run(true);
    const onVisible = () => { if (document.visibilityState === 'visible') run(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);

    const hourly = setInterval(() => run(true), HOUR);
    const expiryCheck = setInterval(() => {
      const exp = sessionExpiresAt();
      if (exp && exp.getTime() - Date.now() < THREE_DAYS_MS) run(true);
    }, CHECK_EVERY_MS);

    return () => {
      stopped = true;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(hourly);
      clearInterval(expiryCheck);
    };
  }, []);

  return null;
}
