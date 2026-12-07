'use client';

/**
 * Finance Office → Payment Accounts.
 * Manage the banks and wallets shown on the student fee and registration payment forms.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Eye, EyeOff, LayoutGrid, Pencil, Plus, RefreshCw, Rows3, Trash2, Upload, Wallet,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { SlidePanel } from '@/src/components/ui/SlidePanel';
import { ConfirmModal } from '@/src/components/ui/ConfirmModal';
import { BankMark } from '@/src/components/payment/BankMark';
import { AccountCard } from '@/src/components/payment/AccountCard';
import {
  PaymentAccount, PaymentAccountInput, paymentAccountsApi,
} from '@/src/lib/paymentAccounts';

type Layout = 'table' | 'cards';
const LAYOUT_KEY = 'fo-payment-accounts-layout';

const EMPTY_FORM: PaymentAccountInput = {
  name: '', shortName: '', type: 'bank', color: '#7B2C8F', logo: null,
  accountName: 'Harmony College PLC', accountNumber: '', status: 'Active',
};

const label = 'block text-[10px] font-mono uppercase tracking-widest text-(--text-muted) mb-1.5';
const field = 'w-full h-10 px-3 rounded-lg border border-(--border-default) bg-(--bg-input) text-sm text-(--text-primary) outline-none focus:border-gold';
const iconBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-lg border border-(--border-default) text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay) transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

/** Shrinks an uploaded logo to a 128×128 PNG on a white background, fitted to 90% and centred. */
function toLogoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      reject(new Error('Please choose a PNG, JPEG or WebP image.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 128, box = size * 0.9;
      const scale = Math.min(box / img.width, box / img.height);
      const w = img.width * scale, h = img.height * scale;
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error('Could not read the image.')); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the image.')); };
    img.src = url;
  });
}

export function FOPaymentAccountsView() {
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [layout, setLayout] = useState<Layout>('table');

  const [editing, setEditing] = useState<PaymentAccount | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [form, setForm] = useState<PaymentAccountInput>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<PaymentAccount | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem(LAYOUT_KEY);
    if (saved === 'table' || saved === 'cards') setLayout(saved);
  }, []);
  const chooseLayout = (l: Layout) => { setLayout(l); localStorage.setItem(LAYOUT_KEY, l); };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setAccounts(await paymentAccountsApi.listAll()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load payment accounts.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // ── Row actions ───────────────────────────────────────────────────────────
  const move = async (index: number, dir: -1 | 1) => {
    const next = [...accounts];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    setAccounts(next);
    try { await paymentAccountsApi.reorder(next.map(a => a.id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not change the order.'); void load(); }
  };

  const toggleStatus = async (a: PaymentAccount) => {
    setBusyId(a.id);
    try {
      const updated = await paymentAccountsApi.update(a.id, { status: a.status === 'Active' ? 'Hidden' : 'Active' });
      setAccounts(list => list.map(x => (x.id === a.id ? updated : x)));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update the account.'); }
    finally { setBusyId(null); }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const target = toDelete;
    setToDelete(null);
    setBusyId(target.id);
    try {
      await paymentAccountsApi.remove(target.id);
      setAccounts(list => list.filter(x => x.id !== target.id));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete the account.'); }
    finally { setBusyId(null); }
  };

  // ── Form ──────────────────────────────────────────────────────────────────
  const openForm = (a: PaymentAccount | null) => {
    setEditing(a);
    setForm(a ? {
      name: a.name, shortName: a.shortName, type: a.type, color: a.color, logo: a.logo,
      accountName: a.accountName, accountNumber: a.accountNumber, status: a.status,
    } : EMPTY_FORM);
    setFormError('');
    setPanelOpen(true);
  };

  const set = <K extends keyof PaymentAccountInput>(k: K, v: PaymentAccountInput[K]) =>
    setForm(f => ({ ...f, [k]: v }));

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    try { set('logo', await toLogoDataUrl(file)); setFormError(''); }
    catch (e) { setFormError(e instanceof Error ? e.message : 'Could not read the image.'); }
    finally { if (fileRef.current) fileRef.current.value = ''; }
  };

  const save = async () => {
    if (form.name.trim().length < 2) { setFormError('Enter the bank or wallet name.'); return; }
    if (!form.shortName.trim()) { setFormError('Enter a short name (shown under the logo).'); return; }
    if (form.accountName.trim().length < 2) { setFormError('Enter the account holder name.'); return; }
    setSaving(true); setFormError('');
    try {
      const payload = { ...form, name: form.name.trim(), shortName: form.shortName.trim(), accountName: form.accountName.trim(), accountNumber: form.accountNumber.trim() };
      if (editing) {
        const updated = await paymentAccountsApi.update(editing.id, payload);
        setAccounts(list => list.map(x => (x.id === editing.id ? updated : x)));
      } else {
        const created = await paymentAccountsApi.create(payload);
        setAccounts(list => [...list, created]);
      }
      setPanelOpen(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const preview: PaymentAccount = {
    id: editing?.id ?? 'preview', sortOrder: 0, ...form,
    name: form.name || 'Bank name', shortName: form.shortName || 'BANK',
    accountName: form.accountName || 'Account name',
  };

  // ── Pieces ────────────────────────────────────────────────────────────────
  const statusPill = (a: PaymentAccount) => (
    <span className={`inline-flex items-center h-6 px-2 rounded-md border text-[11px] font-semibold ${
      a.status === 'Active'
        ? 'bg-(--status-success-bg) text-(--status-success) border-(--status-success-border)'
        : 'bg-(--hover-overlay) text-(--text-muted) border-(--border-default)'
    }`}>
      {a.status === 'Active' ? 'Active' : 'Hidden'}
    </span>
  );

  const actions = (a: PaymentAccount, i: number) => (
    <div className="flex items-center justify-end gap-1">
      <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0}
        aria-label={`Move ${a.name} up`} title="Move up"><ArrowUp className="w-4 h-4" /></button>
      <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={i === accounts.length - 1}
        aria-label={`Move ${a.name} down`} title="Move down"><ArrowDown className="w-4 h-4" /></button>
      <button type="button" className={iconBtn} onClick={() => toggleStatus(a)} disabled={busyId === a.id}
        aria-label={a.status === 'Active' ? `Hide ${a.name} from payment forms` : `Show ${a.name} on payment forms`}
        title={a.status === 'Active' ? 'Hide from forms' : 'Show on forms'}>
        {a.status === 'Active' ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
      <button type="button" className={iconBtn} onClick={() => openForm(a)}
        aria-label={`Edit ${a.name}`} title="Edit"><Pencil className="w-4 h-4" /></button>
      <button type="button" className={`${iconBtn} hover:text-(--status-danger) hover:bg-(--status-danger-bg) hover:border-(--status-danger-border)`}
        onClick={() => setToDelete(a)} disabled={busyId === a.id}
        aria-label={`Delete ${a.name}`} title="Delete"><Trash2 className="w-4 h-4" /></button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-(--text-primary)">Payment Accounts</h1>
          <p className="text-sm text-(--text-muted) mt-1">Banks and wallets students see when they pay fees and the registration fee.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div role="group" aria-label="Layout" className="inline-flex p-1 rounded-lg border border-(--border-default) bg-(--hover-overlay)">
            {(['table', 'cards'] as Layout[]).map(l => (
              <button key={l} type="button" onClick={() => chooseLayout(l)} aria-pressed={layout === l}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  layout === l ? 'bg-gold text-black' : 'text-(--text-muted) hover:text-(--text-primary)'
                }`}>
                {l === 'table' ? <Rows3 className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
                {l === 'table' ? 'Table' : 'Cards'}
              </button>
            ))}
          </div>
          <button type="button" onClick={load} className={`${iconBtn} w-10 h-10`} aria-label="Refresh payment accounts" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" />} onClick={() => openForm(null)}>
            Add Payment Option
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg text-xs border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{error}</div>
      )}

      {loading && accounts.length === 0 ? (
        <div className="h-40 rounded-2xl border border-(--border-default) bg-(--bg-card) animate-pulse" />
      ) : accounts.length === 0 ? (
        <div className="flex flex-col items-center text-center gap-3 py-14 rounded-2xl border border-dashed border-(--border-default)">
          <Wallet className="w-8 h-8 text-(--text-faint)" />
          <p className="text-sm font-semibold text-(--text-primary)">No payment accounts yet</p>
          <p className="text-xs text-(--text-muted) max-w-xs">Students will see a notice asking them to call the college until you add one.</p>
        </div>
      ) : layout === 'table' ? (
        <div className="ds-card rounded-2xl border overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-[10px] font-mono uppercase tracking-widest text-(--text-muted) border-b border-(--border-default)">
                <th className="px-4 py-3 font-semibold">Method</th>
                <th className="px-4 py-3 font-semibold">Account</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a, i) => (
                <tr key={a.id} className={`border-b last:border-0 border-(--border-subtle) ${a.status === 'Hidden' ? 'opacity-60' : ''}`}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <BankMark account={a} size="md" />
                      <div className="min-w-0">
                        <p className="font-semibold text-(--text-primary) truncate">{a.name}</p>
                        <p className="text-xs text-(--text-muted)">{a.shortName} · {a.type === 'mobile' ? 'Mobile money' : 'Bank transfer'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {a.accountNumber
                      ? <p className="font-mono font-bold text-(--gold-ink) break-all">{a.accountNumber}</p>
                      : <p className="text-xs font-semibold text-(--status-warning)">No number yet</p>}
                    <p className="text-xs text-(--text-muted)">{a.accountName}</p>
                  </td>
                  <td className="px-4 py-3">{statusPill(a)}</td>
                  <td className="px-4 py-3">{actions(a, i)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {accounts.map((a, i) => (
            <div key={a.id} className={`p-3 rounded-2xl border space-y-3 ${
              a.status === 'Hidden' ? 'border-dashed border-(--border-strong) opacity-70' : 'border-(--border-default) bg-(--bg-card)'
            }`}>
              <AccountCard account={a} controls={false} />
              <div className="flex items-center justify-between gap-2">
                {statusPill(a)}
                {actions(a, i)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / edit */}
      <SlidePanel
        isOpen={panelOpen}
        onClose={() => !saving && setPanelOpen(false)}
        title={editing ? 'Edit payment option' : 'Add payment option'}
        subtitle="Shown to students on the payment forms"
        width="max-w-xl"
        bodyClassName="pb-0!"
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={label} htmlFor="pa-name">Bank or wallet name</label>
              <input id="pa-name" className={field} value={form.name} maxLength={80}
                placeholder="Commercial Bank of Ethiopia" onChange={e => set('name', e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="pa-short">Short name</label>
              <input id="pa-short" className={field} value={form.shortName} maxLength={16}
                placeholder="CBE" onChange={e => set('shortName', e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="pa-type">Type</label>
              <select id="pa-type" className={field} value={form.type}
                onChange={e => set('type', e.target.value as PaymentAccountInput['type'])}>
                <option value="bank">Bank transfer</option>
                <option value="mobile">Mobile money</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="pa-number">{form.type === 'mobile' ? 'Wallet number' : 'Account number'}</label>
              <input id="pa-number" className={`${field} font-mono`} value={form.accountNumber} inputMode="numeric" maxLength={40}
                placeholder={form.type === 'mobile' ? '09XX XXX XXX' : '1000 0000 0000 0'}
                onChange={e => set('accountNumber', e.target.value.replace(/[^0-9 -]/g, ''))} />
            </div>
            <div>
              <label className={label} htmlFor="pa-holder">Account name</label>
              <input id="pa-holder" className={field} value={form.accountName} maxLength={80}
                onChange={e => set('accountName', e.target.value)} />
            </div>
          </div>

          {/* Logo */}
          <div>
            <p className={label}>Logo</p>
            <div className="flex items-center gap-2 flex-wrap">
              {form.logo && (
                <button type="button" aria-label="Current logo (selected)" title="Current logo"
                  className="w-14 h-14 rounded-xl bg-white border-2 border-gold ring-2 ring-gold/40 overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={form.logo} alt="" className="w-full h-full object-contain p-1.5" />
                </button>
              )}
              <button type="button" onClick={() => fileRef.current?.click()} aria-label="Upload a logo" title="Upload a logo"
                className="w-14 h-14 rounded-xl border-2 border-dashed border-(--border-strong) text-(--text-muted) hover:text-(--text-primary) hover:border-gold inline-flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors">
                <Upload className="w-4 h-4" /> Upload
              </button>
              <button type="button" onClick={() => set('logo', null)} aria-label="Use no logo" title="No logo (colour badge)"
                aria-pressed={!form.logo}
                className={`w-14 h-14 rounded-xl border-2 inline-flex flex-col items-center justify-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                  !form.logo ? 'border-gold ring-2 ring-gold/40 text-(--text-primary)' : 'border-(--border-default) text-(--text-muted)'
                }`}>
                <BankMark account={{ ...preview, logo: null }} size="sm" />
                No logo
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={e => onUpload(e.target.files?.[0])} />
            </div>
            <p className="text-xs text-(--text-faint) mt-1.5">PNG, JPEG or WebP. It is resized to 128×128 on a white background.</p>
          </div>

          <div className="flex items-end gap-6 flex-wrap">
            <div>
              <label className={label} htmlFor="pa-color">Brand colour</label>
              <div className="flex items-center gap-2">
                <input id="pa-color" type="color" value={form.color} onChange={e => set('color', e.target.value)}
                  className="w-10 h-10 rounded-lg border border-(--border-default) bg-transparent cursor-pointer p-0.5" />
                <span className="font-mono text-xs text-(--text-muted) uppercase">{form.color}</span>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 h-10 text-sm text-(--text-primary) cursor-pointer select-none">
              <input type="checkbox" className="w-4 h-4 accent-[#E9C349]" checked={form.status === 'Active'}
                onChange={e => set('status', e.target.checked ? 'Active' : 'Hidden')} />
              Show on the form
            </label>
          </div>

          <div>
            <p className={label}>Preview</p>
            <AccountCard account={preview} controls={false} />
          </div>

          {formError && (
            <div className="p-3 rounded-lg text-xs border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{formError}</div>
          )}

          {/* Sticky footer */}
          <div className="sticky bottom-0 -mx-6 px-6 py-4 flex justify-end gap-2 border-t border-(--border-default) bg-(--bg-modal)">
            <Button type="button" variant="secondary" onClick={() => setPanelOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="button" variant="primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add payment option'}
            </Button>
          </div>
        </div>
      </SlidePanel>

      <ConfirmModal
        isOpen={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={confirmDelete}
        title="Delete payment option?"
        message={toDelete ? `${toDelete.name} will no longer appear on payment forms. Past submissions keep their method name.` : ''}
        variant="danger"
        confirmLabel="Delete"
      />
    </div>
  );
}
