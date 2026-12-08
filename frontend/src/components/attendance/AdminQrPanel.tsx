'use client';

/** Admin: the campus QR code, location & rules, today's counts, audit log and code history. */

import React, { useCallback, useEffect, useState } from 'react';
import { SavePdfButton } from '../ui/SavePdfButton';
import {
  QrCode, RefreshCw, Power, MapPin, LocateFixed, ExternalLink, Save, CheckCircle2, XCircle, History, ScrollText, AlertTriangle,
} from 'lucide-react';
import {
  dailyAttendanceApi, REASON_LABEL, type AdminQrOverview, type AttendanceSettings, type CheckInLogRow,
} from '@/src/lib/dailyAttendanceApi';
import { Button } from '../ui/Button';
import { ConfirmModal } from '../ui/ConfirmModal';
import { ToastContainer, useToast } from '../ui/States';
import { QrCodeDisplay } from './QrCodeDisplay';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']] as const;
const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fmtM = (m: number | null) => (m === null ? '—' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

const inputCls = 'w-full px-3 py-2.5 rounded-xl border text-sm font-sans focus:outline-none focus:border-(--brand-gold)';
const inputStyle: React.CSSProperties = { backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)', color: 'var(--text-primary)' };

type Form = {
  latitude: string; longitude: string; radiusM: string; maxAccuracyM: string; maxLocationAgeS: string;
  timezone: string; checkInOpens: string; checkInCloses: string; lateAfter: string; checkInDays: number[];
};

const toForm = (s: AttendanceSettings): Form => ({
  latitude: s.latitude?.toString() ?? '', longitude: s.longitude?.toString() ?? '',
  radiusM: String(s.radiusM), maxAccuracyM: String(s.maxAccuracyM), maxLocationAgeS: String(s.maxLocationAgeS),
  timezone: s.timezone, checkInOpens: s.checkInOpens, checkInCloses: s.checkInCloses, lateAfter: s.lateAfter ?? '',
  checkInDays: s.checkInDays,
});

function Section({ icon, title, children, actions }: { icon: React.ReactNode; title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>{icon}{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold font-sans" style={{ color: 'var(--text-secondary)' }}>{label}</span>
      {children}
      {hint && <span className="block text-[11px] font-sans" style={{ color: 'var(--text-faint)' }}>{hint}</span>}
    </label>
  );
}

export function AdminQrPanel() {
  const [data, setData]         = useState<AdminQrOverview | null>(null);
  const [error, setError]       = useState<string | null>(null);
  const [form, setForm]         = useState<Form | null>(null);
  const [saving, setSaving]     = useState(false);
  const [busy, setBusy]         = useState(false);
  const [confirm, setConfirm]   = useState<'regenerate' | 'deactivate' | null>(null);
  const [locating, setLocating] = useState<string | null>(null);
  const [logDate, setLogDate]   = useState('');
  const [logResult, setLogResult] = useState('');
  const [log, setLog]           = useState<CheckInLogRow[] | null>(null);
  const { toast, show, hide }   = useToast();

  const load = useCallback(async (resetForm = false) => {
    try {
      const d = await dailyAttendanceApi.overview();
      setData(d); setError(null);
      setLogDate(cur => cur || d.today.date);
      if (resetForm) setForm(toForm(d.settings));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load check-in settings.'); }
  }, []);

  const loadLog = useCallback(async () => {
    if (!logDate) return;
    try { setLog((await dailyAttendanceApi.checkIns({ date: logDate, result: logResult })).checkIns); }
    catch { /* keep what is shown */ }
  }, [logDate, logResult]);

  useEffect(() => { load(true); }, [load]);
  useEffect(() => { loadLog(); }, [loadLog]);
  // Live counts + log while the tab is visible.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') { load(); loadLog(); } }, 15_000);
    return () => clearInterval(t);
  }, [load, loadLog]);

  const runCode = async (action: 'generate' | 'deactivate') => {
    setBusy(true); setConfirm(null);
    try {
      if (action === 'generate') await dailyAttendanceApi.generate(); else await dailyAttendanceApi.deactivate();
      show(action === 'generate' ? 'New QR code is active. The previous code no longer works.' : 'Check-in switched off. Generate a new code to reopen it.', 'success');
      await load();
    } catch (e) { show(e instanceof Error ? e.message : 'Action failed.', 'error'); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const s = await dailyAttendanceApi.saveSettings({
        latitude: Number(form.latitude), longitude: Number(form.longitude),
        radiusM: Number(form.radiusM), maxAccuracyM: Number(form.maxAccuracyM), maxLocationAgeS: Number(form.maxLocationAgeS),
        timezone: form.timezone.trim(), checkInOpens: form.checkInOpens, checkInCloses: form.checkInCloses,
        lateAfter: form.lateAfter || null, checkInDays: form.checkInDays,
      });
      setForm(toForm(s));
      show('Check-in settings saved.', 'success');
      load();
    } catch (e) { show(e instanceof Error ? e.message : 'Could not save settings.', 'error'); }
    finally { setSaving(false); }
  };

  /** High-accuracy fix: wait up to 25 s for ±20 m, warn if the best is worse than ±30 m. */
  const useMyLocation = () => {
    if (!navigator.geolocation) { show('This browser cannot share its location.', 'error'); return; }
    let best: GeolocationPosition | null = null;
    setLocating('Getting a precise fix…');
    const finish = () => {
      navigator.geolocation.clearWatch(id); clearTimeout(timer); setLocating(null);
      if (!best) { show('Could not get your location. Turn on GPS / precise location and try again.', 'error'); return; }
      const { latitude, longitude, accuracy } = best.coords;
      setForm(f => f && { ...f, latitude: latitude.toFixed(7), longitude: longitude.toFixed(7) });
      if (accuracy > 30) show(`Location set, but it is only accurate to ±${Math.round(accuracy)} m. Stand outdoors near the check-in point and try again for a better fix.`, 'warning');
      else show(`Location set (±${Math.round(accuracy)} m). Remember to save.`, 'success');
    };
    const id = navigator.geolocation.watchPosition(
      pos => {
        if (!best || pos.coords.accuracy < best.coords.accuracy) best = pos;
        setLocating(`Best so far ±${Math.round(best.coords.accuracy)} m…`);
        if (best.coords.accuracy <= 20) finish();
      },
      err => { if (err.code === 1) { best = null; finish(); } },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 25_000 },
    );
    const timer = setTimeout(finish, 25_000);
  };

  if (error && !data) return <p className="text-sm" style={{ color: 'var(--status-danger)' }}>{error}</p>;
  if (!data || !form) return <div className="h-64 rounded-2xl animate-pulse" style={{ backgroundColor: 'var(--hover-overlay)' }} />;

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => f && { ...f, [k]: e.target.value });
  const lat = Number(form.latitude), lng = Number(form.longitude);
  const mapUrl = form.latitude && form.longitude ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}` : null;

  return (
    <div className="space-y-6">
      <ToastContainer variant={toast.variant} message={toast.message} visible={toast.visible} onDismiss={hide} />

      {/* Today */}
      <div className="grid grid-cols-2 gap-4">
        {[
          { label: 'Checked in today', value: data.today.accepted, icon: <CheckCircle2 className="w-5 h-5" />, color: 'var(--status-success)' },
          { label: 'Refused today',    value: data.today.rejected, icon: <XCircle className="w-5 h-5" />,      color: 'var(--status-danger)' },
        ].map(k => (
          <div key={k.label} className="rounded-2xl border p-4" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
            <p className="text-[11px] font-mono uppercase tracking-wider flex items-center gap-1.5" style={{ color: k.color }}>{k.icon}{k.label}</p>
            <p className="text-3xl font-mono font-bold mt-1" style={{ color: 'var(--text-primary)' }}>{k.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Code */}
        <Section icon={<QrCode className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} />} title="Check-in QR code">
          {!data.settings.configured && (
            <p className="text-xs rounded-xl p-3 flex gap-2" style={{ backgroundColor: 'var(--status-warning-bg)', color: 'var(--status-warning)' }}>
              <AlertTriangle className="w-4 h-4 shrink-0" /> Set the campus location below — students cannot check in until it is saved.
            </p>
          )}
          {data.active ? (
            <>
              <QrCodeDisplay token={data.active.token} hours={data.settings.hours} orgName={data.orgName} />
              <p className="text-xs text-center font-sans" style={{ color: 'var(--text-muted)' }}>
                Active since {fmtDateTime(data.active.createdAt)} · created by {data.active.createdBy}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" icon={<RefreshCw className="w-4 h-4" />} disabled={busy} onClick={() => setConfirm('regenerate')}>Regenerate</Button>
                <Button variant="danger" size="sm" icon={<Power className="w-4 h-4" />} disabled={busy} onClick={() => setConfirm('deactivate')}>Deactivate</Button>
              </div>
            </>
          ) : (
            <div className="text-center space-y-3 py-6">
              <QrCode className="w-12 h-12 mx-auto" style={{ color: 'var(--text-faint)' }} />
              <p className="text-sm font-sans" style={{ color: 'var(--text-muted)' }}>No active code — nobody can check in right now.</p>
              <Button variant="gold" size="sm" icon={<QrCode className="w-4 h-4" />} disabled={busy} onClick={() => runCode('generate')}>Generate QR code</Button>
            </div>
          )}
        </Section>

        {/* Settings */}
        <Section icon={<MapPin className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} />} title="Location & rules"
          actions={<Button variant="gold" size="sm" icon={<Save className="w-4 h-4" />} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude"><input className={inputCls} style={inputStyle} inputMode="decimal" value={form.latitude} onChange={set('latitude')} placeholder="9.0300000" /></Field>
            <Field label="Longitude"><input className={inputCls} style={inputStyle} inputMode="decimal" value={form.longitude} onChange={set('longitude')} placeholder="38.7400000" /></Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="sm" icon={<LocateFixed className="w-4 h-4" />} onClick={useMyLocation} disabled={!!locating}>
              {locating ?? 'Use my current location'}
            </Button>
            {mapUrl && (
              <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold flex items-center gap-1" style={{ color: 'var(--brand-gold)' }}>
                Open on map <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Radius (m)" hint="20–5000"><input className={inputCls} style={inputStyle} type="number" value={form.radiusM} onChange={set('radiusM')} /></Field>
            <Field label="Max GPS error (m)" hint="5–500"><input className={inputCls} style={inputStyle} type="number" value={form.maxAccuracyM} onChange={set('maxAccuracyM')} /></Field>
            <Field label="Max location age (s)" hint="10–600"><input className={inputCls} style={inputStyle} type="number" value={form.maxLocationAgeS} onChange={set('maxLocationAgeS')} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Opens"><input className={inputCls} style={inputStyle} type="time" value={form.checkInOpens} onChange={set('checkInOpens')} /></Field>
            <Field label="Closes"><input className={inputCls} style={inputStyle} type="time" value={form.checkInCloses} onChange={set('checkInCloses')} /></Field>
            <Field label="Late after" hint="Empty = never late"><input className={inputCls} style={inputStyle} type="time" value={form.lateAfter} onChange={set('lateAfter')} /></Field>
          </div>
          <Field label="Check-in days">
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map(([d, label]) => {
                const on = form.checkInDays.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on}
                    onClick={() => setForm(f => f && { ...f, checkInDays: on ? f.checkInDays.filter(x => x !== d) : [...f.checkInDays, d].sort() })}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
                    style={on
                      ? { background: 'var(--brand-gold)', color: 'var(--text-inverse)', borderColor: 'var(--brand-gold)' }
                      : { color: 'var(--text-muted)', borderColor: 'var(--border-default)' }}>
                    {label}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Time zone" hint="IANA name, e.g. Africa/Addis_Ababa">
            <input className={inputCls} style={inputStyle} value={form.timezone} onChange={set('timezone')} />
          </Field>
          {data.settings.updatedBy && (
            <p className="text-[11px] font-mono" style={{ color: 'var(--text-faint)' }}>Last saved {fmtDateTime(data.settings.updatedAt)} by {data.settings.updatedBy}</p>
          )}
        </Section>
      </div>

      {/* Audit log */}
      <Section icon={<ScrollText className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} />} title="Check-in log"
        actions={
          <div className="flex flex-wrap gap-2">
            <input type="date" className={`${inputCls} w-auto py-1.5`} style={inputStyle} value={logDate} onChange={e => setLogDate(e.target.value)} aria-label="Date" />
            <select className={`${inputCls} w-auto py-1.5`} style={inputStyle} value={logResult} onChange={e => setLogResult(e.target.value)} aria-label="Result">
              <option value="">All results</option>
              <option value="accepted">Accepted</option>
              <option value="rejected">Refused</option>
            </select>
            <SavePdfButton compact csv disabled={!log} build={() => ({
              filename: `Checkin_Log_${logDate}`, title: 'Attendance Check-in Log',
              subtitle: [logDate, logResult === 'accepted' ? 'Accepted only' : logResult === 'rejected' ? 'Refused only' : ''].filter(Boolean).join(' · '),
              headers: ['Time', 'Student', 'Student No.', 'Result', 'Distance', 'GPS error', 'Message'],
              rows: (log ?? []).map(r => [fmtTime(r.createdAt), r.name, r.studentNumber, r.result === 'accepted' ? 'Accepted' : (REASON_LABEL[r.reason ?? ''] ?? 'Refused'),
                fmtM(r.distanceM), r.accuracyM === null ? '' : `±${Math.round(r.accuracyM)} m`, r.message]),
            })} />
            <Button variant="secondary" size="sm" icon={<RefreshCw className="w-4 h-4" />} onClick={loadLog}>Refresh</Button>
          </div>
        }>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-sans">
            <thead className="font-mono text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <tr>{['Time', 'Student', 'Result', 'Distance', 'GPS error', 'Message'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {(log ?? []).map(r => (
                <tr key={r.id} style={{ color: 'var(--text-secondary)' }}>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">{fmtTime(r.createdAt)}</td>
                  <td className="px-3 py-2">{r.name}{r.studentNumber && <span className="block font-mono text-[10px]" style={{ color: 'var(--text-faint)' }}>{r.studentNumber}</span>}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.result === 'accepted'
                      ? <span style={{ color: 'var(--status-success)' }} className="font-semibold">Accepted</span>
                      : <span style={{ color: 'var(--status-danger)' }} className="font-semibold">{REASON_LABEL[r.reason ?? ''] ?? 'Refused'}</span>}
                  </td>
                  <td className="px-3 py-2 font-mono">{fmtM(r.distanceM)}</td>
                  <td className="px-3 py-2 font-mono">{r.accuracyM === null ? '—' : `±${Math.round(r.accuracyM)} m`}</td>
                  <td className="px-3 py-2 max-w-[340px]" style={{ color: 'var(--text-muted)' }}>{r.message ?? '—'}</td>
                </tr>
              ))}
              {log && log.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-8 text-center" style={{ color: 'var(--text-faint)' }}>No check-in attempts for this day.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      {/* History */}
      <Section icon={<History className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} />} title="Code history">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-sans">
            <thead className="font-mono text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <tr>{['Created', 'By', 'Status', 'Ended', 'Check-ins'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.history.map(h => (
                <tr key={h.id} style={{ color: 'var(--text-secondary)' }}>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDateTime(h.createdAt)}</td>
                  <td className="px-3 py-2">{h.createdBy}</td>
                  <td className="px-3 py-2 font-semibold capitalize" style={{ color: h.status === 'active' ? 'var(--status-success)' : 'var(--text-muted)' }}>{h.status}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{h.deactivatedAt ? `${fmtDateTime(h.deactivatedAt)}${h.deactivatedBy ? ` · ${h.deactivatedBy}` : ''}` : '—'}</td>
                  <td className="px-3 py-2 font-mono">{h.acceptedCheckIns}</td>
                </tr>
              ))}
              {data.history.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-6 text-center" style={{ color: 'var(--text-faint)' }}>No codes generated yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <ConfirmModal
        isOpen={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => runCode(confirm === 'regenerate' ? 'generate' : 'deactivate')}
        title={confirm === 'regenerate' ? 'Regenerate the QR code?' : 'Deactivate check-in?'}
        message={confirm === 'regenerate'
          ? 'A new code replaces the current one immediately. Printed or displayed copies of the old code stop working.'
          : 'Nobody can check in until you generate a new code.'}
        variant={confirm === 'regenerate' ? 'warning' : 'danger'}
        confirmLabel={confirm === 'regenerate' ? 'Regenerate' : 'Deactivate'}
      />
    </div>
  );
}
