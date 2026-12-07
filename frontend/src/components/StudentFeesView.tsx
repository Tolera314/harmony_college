'use client';

/**
 * Student → Fees. The student's schedule (worked out by the server from their program's plan and
 * registration date), with "Pay" to send a receipt for the next item.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, CalendarDays, CheckCircle2, Clock, Eye, FileText, Hourglass, Loader2,
  RefreshCw, Send, Upload, Wallet, X,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { SlidePanel } from '@/src/components/ui/SlidePanel';
import { PaymentMethodPicker } from '@/src/components/payment/PaymentMethodPicker';
import {
  Installment, InstallmentStatus, StudentFeesResponse, birr, dateLabel, fetchReceiptBlob, installmentTone,
  statusText, studentFeesApi,
} from '@/src/lib/fees';

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const label = 'block text-[10px] font-mono uppercase tracking-widest text-(--text-muted) mb-1.5';
const field = 'w-full h-10 px-3 rounded-lg border border-(--border-default) bg-(--bg-input) text-sm text-(--text-primary) outline-none focus:border-gold';

const ICONS: Record<InstallmentStatus, React.ReactNode> = {
  'Confirmed': <CheckCircle2 className="w-5 h-5" />,
  'Pending Verification': <Hourglass className="w-5 h-5" />,
  'Rejected': <X className="w-5 h-5" />,
  'Overdue': <AlertTriangle className="w-5 h-5" />,
  'Due': <Clock className="w-5 h-5" />,
  'Upcoming': <CalendarDays className="w-5 h-5" />,
};

function Tile({ title, value, sub, tone }: { title: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="ds-card rounded-2xl border p-4 min-w-0">
      <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">{title}</p>
      <p className={`mt-1.5 font-mono text-lg sm:text-xl font-bold truncate ${tone}`}>{value}</p>
      {sub && <p className="text-xs text-(--text-muted) mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

export default function StudentFeesView() {
  const [data, setData] = useState<StudentFeesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paying, setPaying] = useState<Installment | null>(null);
  const [viewing, setViewing] = useState<Installment | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const r = await studentFeesApi.get();
      setData(r); setError('');
    } catch (e) {
      // A quiet reload keeps what is on screen.
      if (!quiet) setError(e instanceof Error ? e.message : 'Could not load your fees.');
    } finally { if (!quiet) setLoading(false); }
  }, []);

  useEffect(() => {
    void load();
    const quiet = () => { if (document.visibilityState === 'visible') void load(true); };
    window.addEventListener('focus', quiet);
    document.addEventListener('visibilitychange', quiet);
    const t = setInterval(quiet, 60_000);
    return () => { window.removeEventListener('focus', quiet); document.removeEventListener('visibilitychange', quiet); clearInterval(t); };
  }, [load]);

  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(t); }, [notice]);

  const s = data?.summary;
  const items = data?.installments ?? [];
  const nextPayable = items.find(i => i.canPay);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-(--text-primary)">Fees</h1>
          <p className="text-sm text-(--text-muted) mt-1">
            {data ? <>{data.program.name}{s && s.items > 0 ? <> · {s.itemsPaid} of {s.items} payments confirmed</> : null}</> : 'Your payment schedule'}
          </p>
        </div>
        <button type="button" onClick={() => load()} aria-label="Refresh" title="Refresh"
          className="self-start sm:self-auto inline-flex items-center justify-center w-10 h-10 rounded-lg border border-(--border-default) text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay) cursor-pointer">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {notice && (
        <div role="status" className="flex items-center gap-2 p-3 rounded-lg text-sm border bg-emerald-500/10 text-(--status-success) border-emerald-500/30">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {error && <div role="alert" className="p-3 rounded-lg text-sm border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{error}</div>}

      {loading && !data ? (
        <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl bg-(--hover-overlay) animate-pulse" />)}</div>
      ) : data && (!s || s.items === 0) ? (
        <div className="ds-card rounded-2xl border p-8 text-center">
          <Wallet className="w-8 h-8 mx-auto text-(--text-faint)" />
          <p className="mt-3 font-semibold text-(--text-primary)">No fees yet</p>
          <p className="text-sm text-(--text-muted) mt-1">The Finance Office has not set up payments for {data.program.name} yet.</p>
        </div>
      ) : data && s ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Tile title="Total" value={birr(s.total)} sub={`${s.items} payment${s.items === 1 ? '' : 's'}`} tone="text-(--text-primary)" />
            <Tile title="Paid" value={birr(s.paid)} sub={s.pending ? `${birr(s.pending)} being checked` : undefined} tone="text-(--status-success)" />
            <Tile title="Outstanding" value={birr(s.outstanding)} sub={s.overdueCount ? `${s.overdueCount} overdue` : undefined}
              tone={s.overdueCount ? 'text-(--status-danger)' : 'text-(--status-warning)'} />
            <Tile title="Next payment" value={s.nextAmount != null ? birr(s.nextAmount) : '—'}
              sub={s.nextDueDate ? `${s.nextName} · ${dateLabel(s.nextDueDate)}` : 'Nothing left to pay'} tone="text-(--gold-ink)" />
          </div>

          <ul className="space-y-2.5">
            {items.map(i => {
              const tone = installmentTone[i.status];
              return (
                <li key={i.key} className={`ds-card rounded-2xl border p-3.5 sm:p-4 flex items-center gap-3 ${i.status === 'Overdue' ? 'border-(--status-danger-border)!' : ''}`}>
                  <span className={`w-10 h-10 rounded-xl border inline-flex items-center justify-center shrink-0 ${tone}`}>{ICONS[i.status]}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-(--text-primary) truncate">
                      {i.name}{i.kind === 'monthly' && i.number ? <span className="text-xs font-normal text-(--text-muted)"> · month {i.number}</span> : null}
                    </p>
                    <p className="text-xs text-(--text-muted)">
                      <span className="font-mono">{birr(i.amount)}</span> · due {dateLabel(i.dueDate)}
                      {i.submittedAt && i.status !== 'Rejected' ? <> · sent {dateLabel(i.submittedAt)}</> : null}
                    </p>
                    {i.status === 'Rejected' && i.rejectionReason && (
                      <p className="text-xs text-(--status-danger) mt-0.5">Rejected: {i.rejectionReason}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`${i.canPay ? "hidden sm:inline-flex" : "inline-flex"} items-center h-6 px-2 rounded-md border text-[11px] font-semibold whitespace-nowrap ${tone}`}>{statusText(i.status)}</span>
                    {i.canPay ? (
                      <Button size="sm" variant={i === nextPayable || i.status === 'Overdue' || i.status === 'Rejected' ? 'primary' : 'secondary'}
                        onClick={() => setPaying(i)}>
                        {i.status === 'Rejected' ? 'Send again' : 'Pay'}
                      </Button>
                    ) : i.paymentId ? (
                      <button type="button" onClick={() => setViewing(i)} aria-label={`View receipt for ${i.name}`} title="View receipt"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay) cursor-pointer">
                        <Eye className="w-4 h-4" />
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      <PayPanel item={paying} onClose={() => setPaying(null)}
        onSent={label => { setPaying(null); setNotice(`Receipt for ${label} sent. The office will check it.`); void load(true); }} />

      <SlidePanel isOpen={!!viewing} onClose={() => setViewing(null)} title={viewing ? `Receipt · ${viewing.name}` : ''}
        subtitle={viewing ? `${birr(viewing.amount)} · ${statusText(viewing.status)}` : ''} width="max-w-lg">
        {viewing?.paymentId && <ReceiptView url={studentFeesApi.receiptUrl(viewing.paymentId)} />}
      </SlidePanel>
    </div>
  );
}

function ReceiptView({ url }: { url: string }) {
  const [blob, setBlob] = useState<{ url: string; type: string } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true; let made: string | null = null;
    fetchReceiptBlob(url)
      .then(b => { made = b.url; if (alive) setBlob(b); else URL.revokeObjectURL(b.url); })
      .catch(e => alive && setErr(e instanceof Error ? e.message : 'Could not load the receipt.'));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [url]);
  if (err) return <p className="text-sm text-(--status-danger)">{err}</p>;
  if (!blob) return <div className="h-48 rounded-xl bg-(--hover-overlay) animate-pulse" />;
  if (blob.type === 'application/pdf') {
    return (
      <a href={blob.url} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-3 p-4 rounded-xl border border-(--border-default) hover:border-gold text-(--text-primary)">
        <FileText className="w-6 h-6 text-(--status-danger)" /><span className="text-sm font-semibold">Open PDF receipt</span>
      </a>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={blob.url} alt="Your payment receipt" className="w-full rounded-xl border border-(--border-default)" />;
}

function PayPanel({ item, onClose, onSent }: { item: Installment | null; onClose: () => void; onSent: (label: string) => void }) {
  const [method, setMethod] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { setMethod(''); setFile(null); setReference(''); setNote(''); setErr(''); }, [item?.key]);
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setThumb(null); return; }
    const u = URL.createObjectURL(file); setThumb(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    if (!ACCEPT.includes(f.type)) { setErr('Use a JPG, PNG, WEBP or PDF file.'); return; }
    if (f.size > MAX_BYTES) { setErr('The receipt must be 5 MB or smaller.'); return; }
    setErr(''); setFile(f);
  };

  const send = async () => {
    if (!item) return;
    if (!method) { setErr('Choose where you paid.'); return; }
    if (!file) { setErr('Upload a screenshot or photo of your payment receipt.'); return; }
    const form = new FormData();
    if (item.month) form.append('month', item.month); else if (item.feeId) form.append('feeId', item.feeId);
    form.append('paymentMethod', method);
    if (reference.trim()) form.append('reference', reference.trim());
    if (note.trim()) form.append('note', note.trim());
    form.append('receipt', file);
    setBusy(true); setErr('');
    try {
      const r = await studentFeesApi.submit(form);
      onSent(r.payment.label ?? item.name);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not send the receipt.'); }
    finally { setBusy(false); }
  };

  return (
    <SlidePanel isOpen={!!item} onClose={() => !busy && onClose()} title={item ? `Pay · ${item.name}` : ''}
      subtitle="Pay to a college account, then send the receipt" width="max-w-xl" bodyClassName="pb-0!">
      {item && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-gold/30 bg-gold/5 p-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">Amount</p>
              <p className="font-mono text-3xl font-bold text-(--gold-ink)">{birr(item.amount)}</p>
            </div>
            <p className={`text-sm text-right ${item.status === 'Overdue' ? 'text-(--status-danger) font-semibold' : 'text-(--text-muted)'}`}>
              {item.status === 'Overdue' ? 'Overdue since' : 'Due'}<br />{dateLabel(item.dueDate)}
            </p>
          </div>
          {item.status === 'Rejected' && item.rejectionReason && (
            <p className="p-3 rounded-lg text-sm border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">
              Your last receipt was rejected: {item.rejectionReason}
            </p>
          )}

          <PaymentMethodPicker value={method} onChange={a => setMethod(a.name)} valueBy="name" label="Where did you pay?" />

          <div>
            <p className={label}>Receipt <span className="text-(--status-danger)">*</span></p>
            <input ref={input} type="file" accept={ACCEPT.join(',')} className="sr-only" aria-label="Receipt file"
              onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            {file ? (
              <div className="flex items-center gap-3 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5">
                {thumb
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={thumb} alt="" className="w-14 h-14 rounded-lg object-cover border border-(--border-default)" />
                  : <span className="w-14 h-14 rounded-lg inline-flex items-center justify-center bg-(--hover-overlay)"><FileText className="w-6 h-6 text-(--status-danger)" /></span>}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-(--status-success)">Receipt ready</p>
                  <p className="text-xs text-(--text-muted) truncate">{file.name} · {(file.size / 1024).toFixed(0)} KB</p>
                </div>
                <button type="button" onClick={() => setFile(null)} aria-label="Remove receipt" title="Remove"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-(--text-muted) hover:text-(--status-danger) hover:bg-(--status-danger-bg) cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => input.current?.click()}
                onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
                className={`w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center gap-2 text-center cursor-pointer transition-colors ${
                  drag ? 'border-gold bg-gold/5' : 'border-(--border-strong) hover:border-gold'
                }`}>
                <Upload className="w-6 h-6 text-(--text-muted)" />
                <span className="text-sm font-semibold text-(--text-primary)">Upload a screenshot or photo of the receipt</span>
                <span className="text-xs text-(--text-muted)">JPG, PNG, WEBP or PDF · up to 5 MB</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="fee-ref">Transaction number</label>
              <input id="fee-ref" className={`${field} font-mono`} maxLength={80} value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional" />
            </div>
            <div>
              <label className={label} htmlFor="fee-note">Note</label>
              <input id="fee-note" className={field} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="Optional" />
            </div>
          </div>

          {err && <div role="alert" className="p-3 rounded-lg text-sm border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{err}</div>}

          <div className="sticky bottom-0 -mx-6 px-6 py-4 flex justify-end gap-2 border-t border-(--border-default) bg-(--bg-modal)">
            <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="primary" onClick={send} disabled={busy}
              icon={busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}>
              {busy ? 'Sending…' : 'Send receipt'}
            </Button>
          </div>
        </div>
      )}
    </SlidePanel>
  );
}
