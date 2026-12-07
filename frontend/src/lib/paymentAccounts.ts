'use client';

/**
 * Payment accounts (banks and mobile wallets) shown on payment forms.
 *
 * One module-level cache is shared by every mounted picker. When the Finance Office
 * edits an account, the cache is refreshed and every listener re-renders.
 */

import { useCallback, useEffect, useState } from 'react';

export type PaymentAccountType = 'bank' | 'mobile';
export type PaymentAccountStatus = 'Active' | 'Hidden';

export type PaymentAccount = {
  id: string;
  name: string;          // "Commercial Bank of Ethiopia"
  shortName: string;     // "CBE" – shown under the logo button
  type: PaymentAccountType;
  color: string;         // brand hex
  logo: string | null;   // /images/..., https URL, or data URL
  accountName: string;
  accountNumber: string; // shown as typed; may be empty until the Finance Office fills it in
  status: PaymentAccountStatus;
  sortOrder: number;
};

export type PaymentAccountInput = Omit<PaymentAccount, 'id' | 'sortOrder'>;

/** Used when the API cannot be reached. Mirrors the database's starting list. */
export const DEFAULT_PAYMENT_ACCOUNTS: PaymentAccount[] = [
  { id: 'pa-cbe',      name: 'Commercial Bank of Ethiopia (CBE)', shortName: 'CBE',      type: 'bank',   color: '#7B2C8F', logo: null, accountName: 'Harmony College PLC', accountNumber: '1000188992001', status: 'Active', sortOrder: 1 },
  { id: 'pa-awash',    name: 'Awash Bank',                        shortName: 'Awash',    type: 'bank',   color: '#F18A1F', logo: null, accountName: 'Harmony College PLC', accountNumber: '',              status: 'Active', sortOrder: 2 },
  { id: 'pa-coop',     name: 'Cooperative Bank',                  shortName: 'Coop',     type: 'bank',   color: '#00A0DF', logo: null, accountName: 'Harmony College PLC', accountNumber: '',              status: 'Active', sortOrder: 3 },
  { id: 'pa-telebirr', name: 'Telebirr',                          shortName: 'telebirr', type: 'mobile', color: '#0B7BC1', logo: null, accountName: 'Harmony College PLC', accountNumber: '0911 234 567',  status: 'Active', sortOrder: 4 },
];

const BASE = '/api/payment-accounts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed: ${res.status}`);
  return body as T;
}

// ── Shared cache of the public (active) list ────────────────────────────────

type State = { accounts: PaymentAccount[]; loading: boolean; fallback: boolean };

let state: State = { accounts: [], loading: true, fallback: false };
let inflight: Promise<void> | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function setState(next: State) {
  state = next;
  listeners.forEach(fn => fn());
}

export function loadPaymentAccounts(force = false): Promise<void> {
  if (inflight) return inflight;
  if (loaded && !force) return Promise.resolve();
  inflight = request<{ accounts: PaymentAccount[] }>('')
    .then(({ accounts }) => setState({ accounts, loading: false, fallback: false }))
    .catch(() => setState({ accounts: DEFAULT_PAYMENT_ACCOUNTS, loading: false, fallback: true }))
    .finally(() => { inflight = null; loaded = true; });
  return inflight;
}

/** Active accounts for payment forms. Every mounted picker shares this list. */
export function usePaymentAccounts() {
  const [snap, setSnap] = useState<State>(state);
  useEffect(() => {
    const fn = () => setSnap(state);
    listeners.add(fn);
    fn();
    void loadPaymentAccounts();
    return () => { listeners.delete(fn); };
  }, []);
  const refresh = useCallback(() => loadPaymentAccounts(true), []);
  return { ...snap, refresh };
}

// ── Finance Office management ───────────────────────────────────────────────

/** After any change, reload the public list so open pickers update. */
async function afterChange<T>(p: Promise<T>): Promise<T> {
  const result = await p;
  void loadPaymentAccounts(true);
  return result;
}

export const paymentAccountsApi = {
  listAll: () => request<{ accounts: PaymentAccount[] }>('/manage').then(r => r.accounts),
  create: (data: PaymentAccountInput) =>
    afterChange(request<{ account: PaymentAccount }>('', { method: 'POST', body: JSON.stringify(data) }).then(r => r.account)),
  update: (id: string, data: Partial<PaymentAccountInput>) =>
    afterChange(request<{ account: PaymentAccount }>(`/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }).then(r => r.account)),
  remove: (id: string) =>
    afterChange(request<{ ok: true }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  reorder: (ids: string[]) =>
    afterChange(request<{ ok: true }>('/reorder', { method: 'PUT', body: JSON.stringify({ ids }) })),
};

// ── Formatting helpers ──────────────────────────────────────────────────────

export const digitsOnly = (n: string) => n.replace(/[\s-]+/g, '');

/** "1000188992001" → "1000 1889 9200 1" */
export function groupDigits(n: string) {
  return digitsOnly(n).replace(/(.{4})(?=.)/g, '$1 ');
}

/** Masks all but the last 4 digits, which stay together: "•••• •••• • 2001". */
export function maskDigits(n: string) {
  const d = digitsOnly(n);
  if (d.length <= 4) return d;
  const dots = '•'.repeat(d.length - 4).replace(/(.{4})(?=.)/g, '$1 ');
  return `${dots} ${d.slice(-4)}`;
}

/** Up to 3 initials: the short name itself when ≤ 3 characters, else first letter of each word. */
export function initialsOf(a: Pick<PaymentAccount, 'shortName' | 'name'>) {
  const s = a.shortName.trim();
  if (s && s.length <= 3) return s.toUpperCase();
  const words = (s || a.name).split(/[\s()-]+/).filter(Boolean);
  const letters = words.length > 1 ? words.map(w => w[0]).join('') : (s || a.name).slice(0, 2);
  return letters.slice(0, 3).toUpperCase();
}

/** Darken (negative) or lighten (positive) a hex colour by a percentage. */
export function shade(hex: string, percent: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const num = parseInt(m[1], 16);
  const f = percent / 100;
  const ch = (c: number) => Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f);
  const r = ch((num >> 16) & 255), g = ch((num >> 8) & 255), b = ch(num & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/** Copies text; falls back to a hidden textarea when the Clipboard API is unavailable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof window !== 'undefined' && window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.readOnly = true;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
