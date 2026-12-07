/**
 * Session-expiry signal shared by the API clients and dashboards.
 *
 * When the backend answers 401 (inactivity timeout, revoked or expired
 * session) an API client calls `notifySessionExpired()` and throws a
 * `SessionExpiredError`. The dashboard listens via `onSessionExpired` and
 * shows its "Session expired — sign in again" overlay, so views don't need to
 * handle (or log) this case themselves.
 */

const EVENT = 'hc:session-expired';

export class SessionExpiredError extends Error {
  readonly sessionExpired = true;
  constructor(message = 'Your session has expired. Please sign in again.') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

export const isSessionExpiredError = (e: unknown): e is SessionExpiredError =>
  e instanceof SessionExpiredError || (!!e && typeof e === 'object' && (e as { sessionExpired?: unknown }).sessionExpired === true);

export function notifySessionExpired(message?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message } }));
}

/** Subscribe; returns the unsubscribe function (fits straight into useEffect). */
export function onSessionExpired(cb: (message?: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => cb((e as CustomEvent<{ message?: string }>).detail?.message);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
