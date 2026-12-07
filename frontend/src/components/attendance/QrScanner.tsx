'use client';

/**
 * Full-screen QR scanner.
 * Back camera at 1280×720; decodes only the centre square of each frame,
 * scaled to ≤480 px, about every 120 ms. Native BarcodeDetector when the
 * browser has it, otherwise jsQR (lazy-loaded). Vibrates when a code is found.
 */

import React, { useEffect, useRef, useState } from 'react';
import { X, CameraOff, ScanLine } from 'lucide-react';
import { looksLikeOurCode, ORG_NAME } from '@/src/lib/dailyAttendanceApi';

type Decoder = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<string | null>;

interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
type BarcodeDetectorCtor = {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

const SCAN_INTERVAL_MS = 120;
const MAX_SIDE = 480;

async function createDecoder(): Promise<Decoder> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (BD) {
    try {
      const formats = (await BD.getSupportedFormats?.()) ?? ['qr_code'];
      if (formats.includes('qr_code')) {
        const detector = new BD({ formats: ['qr_code'] });
        return async canvas => (await detector.detect(canvas))[0]?.rawValue ?? null;
      }
    } catch { /* fall through to jsQR */ }
  }
  const jsQR = (await import('jsqr')).default;
  return async (canvas, ctx) => {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  };
}

function cameraError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Allow the camera for this site in your browser settings, then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device. Use a phone with a camera, or open the link printed under the QR code.';
  }
  if (name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again.';
  return 'The camera could not be started. Close other camera apps and try again.';
}

export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const videoRef  = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint]   = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const doneRef = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    (async () => {
      if (!window.isSecureContext) {
        setError('The camera only works on a secure (https://) page. Open this site over https and try again.');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot use the camera. Open the page in Chrome or Safari on your phone.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        if (!cancelled) setError(cameraError(e));
        return;
      }
      if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }

      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});
      setReady(true);

      const decode = await createDecoder();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      let lastHint = 0;

      const tick = async () => {
        if (cancelled || doneRef.current) return;
        if (video.readyState >= 2 && video.videoWidth) {
          const side = Math.min(video.videoWidth, video.videoHeight);
          const out = Math.min(side, MAX_SIDE);
          canvas.width = canvas.height = out;
          ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, out, out);
          try {
            const text = await decode(canvas, ctx);
            if (text) {
              if (looksLikeOurCode(text)) {
                doneRef.current = true;
                navigator.vibrate?.(80);
                onResultRef.current(text);
                return;
              }
              if (Date.now() - lastHint > 2_500) {
                lastHint = Date.now();
                setHint(`That is not a ${ORG_NAME} check-in code. Point the camera at the code displayed on campus.`);
              }
            }
          } catch { /* keep scanning */ }
        }
        timer = setTimeout(tick, SCAN_INTERVAL_MS);
      };
      tick();
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[150] bg-black flex flex-col" role="dialog" aria-modal="true" aria-label="Scan QR code">
      <div className="flex items-center justify-between px-4 py-3 text-white" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
        <p className="text-sm font-semibold font-sans flex items-center gap-2"><ScanLine className="w-4 h-4" /> Scan the check-in code</p>
        <button onClick={onClose} aria-label="Close scanner" className="p-2 rounded-full bg-white/10 hover:bg-white/20">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        {!error && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[70vmin] h-[70vmin] max-w-[420px] max-h-[420px] rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center text-white">
            <CameraOff className="w-12 h-12 text-white/70" />
            <p className="text-sm font-sans max-w-sm leading-relaxed">{error}</p>
            <button onClick={onClose} className="px-5 py-2.5 rounded-xl bg-white text-black text-sm font-bold">Close</button>
          </div>
        )}
      </div>

      {!error && (
        <p className="px-6 py-4 text-center text-xs font-sans text-white/80" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          {hint ?? (ready ? 'Hold the code inside the square. It scans automatically.' : 'Starting camera…')}
        </p>
      )}
    </div>
  );
}
