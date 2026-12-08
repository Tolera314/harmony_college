'use client';

/**
 * Shows the active check-in QR code. The image encodes a link
 * ({origin}/attend?code=TOKEN) so a phone's camera app opens the check-in page.
 * Full-screen (white, organisation name), PNG download and a print poster.
 */

import React, { useEffect, useState } from 'react';
import { Download, Expand, Printer, X } from 'lucide-react';
import { checkInLink, ORG_NAME } from '@/src/lib/dailyAttendanceApi';
import { Button } from '../ui/Button';

const QR_SIZE = 640;

function useQrDataUrl(text: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setUrl(null); setFailed(false);
    import('qrcode')
      .then(QR => QR.toDataURL(text, { width: QR_SIZE, margin: 2, errorCorrectionLevel: 'M' }))
      .then(u => { if (!cancelled) setUrl(u); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [text]);
  return { url, failed };
}

export function QrCodeDisplay({ token, hours, orgName = ORG_NAME }: { token: string; hours?: string; orgName?: string }) {
  const link = checkInLink(token);
  const { url, failed } = useQrDataUrl(link);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const download = () => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${orgName.replace(/\s+/g, '-').toLowerCase()}-check-in-qr.png`;
    a.click();
  };

  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState(false);
  const print = async () => {
    if (!url) return;
    setPrinting(true); setPrintError(false);
    try {
      (await import('@/src/utils/pdf/qrPosterPdf')).printQrPoster({ qrDataUrl: url, orgName, hours });
    } catch (e) {
      console.error(e); setPrintError(true); setTimeout(() => setPrintError(false), 3000);
    } finally { setPrinting(false); }
  };

  return (
    <div className="space-y-4">
      <div className="mx-auto w-full max-w-[320px] aspect-square rounded-2xl bg-white p-3 flex items-center justify-center">
        {url ? <img src={url} alt="Attendance check-in QR code" className="w-full h-full" style={{ imageRendering: 'pixelated' }} />
          : failed ? <p className="text-xs text-center text-red-600">Could not draw the QR code. Reload the page.</p>
          : <div className="w-full h-full rounded-xl animate-pulse bg-zinc-200" />}
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="gold" size="sm" icon={<Expand className="w-4 h-4" />} onClick={() => setFullscreen(true)} disabled={!url}>Display full-screen</Button>
        <Button variant="secondary" size="sm" icon={<Download className="w-4 h-4" />} onClick={download} disabled={!url}>Download PNG</Button>
        <Button variant="secondary" size="sm" icon={<Printer className="w-4 h-4" />} onClick={print} disabled={!url || printing}>{printing ? 'Preparing…' : printError ? 'Could not make PDF' : 'Print poster'}</Button>
      </div>

      {fullscreen && url && (
        <div className="fixed inset-0 z-[300] bg-white text-black flex flex-col items-center justify-center p-6" role="dialog" aria-modal="true">
          <button onClick={() => setFullscreen(false)} aria-label="Close full-screen"
            className="absolute top-4 right-4 p-3 rounded-full bg-black/5 hover:bg-black/10">
            <X className="w-6 h-6" />
          </button>
          <h1 className="text-3xl sm:text-5xl font-serif font-bold text-center">{orgName}</h1>
          <p className="text-lg sm:text-2xl mt-2 mb-6 text-zinc-600">Scan to check in</p>
          <img src={url} alt="Attendance check-in QR code" className="w-[min(80vw,70vh)] h-[min(80vw,70vh)]" style={{ imageRendering: 'pixelated' }} />
          {hours && <p className="mt-6 text-base sm:text-lg text-zinc-600">Check-in hours: {hours}</p>}
        </div>
      )}
    </div>
  );
}
