'use client';

/**
 * useCheckIn — QR + GPS check-in built for weak connections.
 *
 * • startTracking() begins high-accuracy GPS (watchPosition, maximumAge 0) as
 *   soon as the scanner opens and keeps the best recent reading, so a location
 *   is usually ready by the time the code is read.
 * • submit(qr) waits up to 25 s for a fresh reading within the accuracy limit,
 *   then sends the best fresh one anyway (the server decides).
 * • A reading counts as fresh for (maxLocationAgeS − 10) s, leaving time for
 *   the request itself.
 * • Each request times out after 12 s. Network errors, 429, 5xx and
 *   location_stale are retried with backoff (1, 2, 4, 8 s; +10 s after 429)
 *   for up to 90 s. While offline it waits for the `online` event and takes a
 *   new reading if the old one went stale. If a retry answers
 *   already_checked_in, the first reply was lost — that is a success.
 * • GPS stops when finished; results from an outdated run are ignored.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AttendanceApiError, CHECKED_IN_EVENT, dailyAttendanceApi, type CheckInResult,
} from '@/src/lib/dailyAttendanceApi';

export type CheckInStep = 'idle' | 'locating' | 'sending' | 'done' | 'failed';

export interface CheckInState {
  step:      CheckInStep;
  accuracy:  number | null;   // metres, best usable reading
  attempt:   number;
  offline:   boolean;
  message:   string | null;
  reason:    string | null;
  result:    CheckInResult | null;
  /** true when a retry found the check-in already saved (first reply was lost) */
  recovered: boolean;
}

interface Reading { latitude: number; longitude: number; accuracy: number; timestamp: number }

const LOCATE_TIMEOUT_MS = 25_000;
const RETRY_BUDGET_MS   = 90_000;
const REQUEST_TIMEOUT   = 12_000;
const BACKOFF_MS        = [1_000, 2_000, 4_000, 8_000];

const INITIAL: CheckInState = {
  step: 'idle', accuracy: null, attempt: 0, offline: false, message: null, reason: null, result: null, recovered: false,
};

const GEO_ERROR: Record<number, string> = {
  1: 'Location permission is blocked. Allow location for this site in your browser settings, then try again.',
  2: 'Your phone could not find its location. Turn on GPS / precise location, step near a window and try again.',
  3: 'Getting your location took too long. Turn on GPS / precise location, step near a window and try again.',
};

export function useCheckIn(opts: { maxAccuracyM: number; maxLocationAgeS: number }) {
  const [state, setState] = useState<CheckInState>(INITIAL);
  const watchId  = useRef<number | null>(null);
  const readings = useRef<Reading[]>([]);
  const geoError = useRef<number | null>(null);
  const runId    = useRef(0);
  const optsRef  = useRef(opts);
  optsRef.current = opts;

  const freshMs = () => Math.max(5, optsRef.current.maxLocationAgeS - 10) * 1000;

  /** Best (most accurate) reading that is still fresh, or null. */
  const bestFresh = useCallback((): Reading | null => {
    const cutoff = Date.now() - freshMs();
    const fresh = readings.current.filter(r => r.timestamp >= cutoff);
    readings.current = fresh.slice(-20);
    return fresh.reduce<Reading | null>((b, r) => (!b || r.accuracy < b.accuracy ? r : b), null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopTracking = useCallback(() => {
    if (watchId.current !== null && typeof navigator !== 'undefined') navigator.geolocation?.clearWatch(watchId.current);
    watchId.current = null;
  }, []);

  const startTracking = useCallback(() => {
    if (watchId.current !== null || typeof navigator === 'undefined' || !navigator.geolocation) return;
    geoError.current = null;
    watchId.current = navigator.geolocation.watchPosition(
      pos => {
        geoError.current = null;
        readings.current.push({
          latitude: pos.coords.latitude, longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy, timestamp: pos.timestamp || Date.now(),
        });
        const best = bestFresh();
        if (best) setState(s => (s.step === 'locating' || s.step === 'idle' ? { ...s, accuracy: Math.round(best.accuracy) } : s));
      },
      err => { geoError.current = err.code; },
      { enableHighAccuracy: true, maximumAge: 0, timeout: LOCATE_TIMEOUT_MS },
    );
  }, [bestFresh]);

  useEffect(() => () => { runId.current++; stopTracking(); }, [stopTracking]);

  const reset = useCallback(() => { runId.current++; stopTracking(); setState(INITIAL); }, [stopTracking]);

  const submit = useCallback(async (qr: string) => {
    const run = ++runId.current;
    const live = () => run === runId.current;
    const update = (p: Partial<CheckInState>) => { if (live()) setState(s => ({ ...s, ...p })); };
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
    const fail = (message: string, reason: string | null = null) => {
      update({ step: 'failed', message, reason, offline: false });
      stopTracking();
    };

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return fail('This browser cannot share your location. Open the page in Chrome or Safari on your phone.', 'location_missing');
    }
    setState({ ...INITIAL, step: 'locating' });
    startTracking();

    /** Wait for a fresh reading within the limit; after 25 s take the best fresh one. */
    const locate = async (): Promise<Reading | null> => {
      update({ step: 'locating' });
      const until = Date.now() + LOCATE_TIMEOUT_MS;
      while (live() && Date.now() < until) {
        if (geoError.current === 1) return null; // permission denied: no point waiting
        const best = bestFresh();
        if (best && best.accuracy <= optsRef.current.maxAccuracyM) return best;
        await sleep(250);
      }
      return bestFresh();
    };

    let reading = await locate();
    if (!live()) return;
    if (!reading) return fail(GEO_ERROR[geoError.current ?? 2], 'location_missing');

    const started = Date.now();
    let attempt = 0;

    while (live()) {
      // Offline: wait for the network, then refresh the reading if it went stale.
      if (!navigator.onLine) {
        update({ step: 'sending', offline: true, attempt });
        await new Promise<void>(resolve => {
          const done = () => { window.removeEventListener('online', done); clearTimeout(t); resolve(); };
          const t = setTimeout(done, Math.max(0, RETRY_BUDGET_MS - (Date.now() - started)));
          window.addEventListener('online', done);
        });
        if (!live()) return;
        if (!navigator.onLine) return fail('You are offline. Connect to Wi-Fi or mobile data and try again.', 'network');
        update({ offline: false });
      }
      if (Date.now() - reading.timestamp > freshMs()) {
        const next = await locate();
        if (!live()) return;
        if (!next) return fail(GEO_ERROR[geoError.current ?? 2], 'location_missing');
        reading = next;
      }

      attempt++;
      update({ step: 'sending', attempt, accuracy: Math.round(reading.accuracy), offline: false });
      try {
        const result = await dailyAttendanceApi.checkIn({
          qr, latitude: reading.latitude, longitude: reading.longitude,
          accuracy: reading.accuracy, locationTimestamp: reading.timestamp,
        }, REQUEST_TIMEOUT);
        if (!live()) return;
        update({ step: 'done', result, message: null, reason: null });
        stopTracking();
        window.dispatchEvent(new CustomEvent(CHECKED_IN_EVENT, { detail: result }));
        return;
      } catch (e) {
        if (!live()) return;
        const err = e instanceof AttendanceApiError ? e : new AttendanceApiError('Something went wrong.', 0, 'network');

        if (err.reason === 'already_checked_in' && attempt > 1) {
          update({ step: 'done', recovered: true, message: null, reason: null });
          stopTracking();
          window.dispatchEvent(new CustomEvent(CHECKED_IN_EVENT));
          return;
        }

        const retryable = err.status === 0 || err.status === 429 || err.status >= 500 || err.reason === 'location_stale';
        if (!retryable) return fail(err.message, err.reason);

        const delay = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)] + (err.status === 429 ? 10_000 : 0);
        if (Date.now() - started + delay > RETRY_BUDGET_MS) {
          return fail(err.status === 0
            ? 'Could not reach the server. Check your connection and try again.'
            : err.message, err.reason);
        }
        if (err.reason === 'location_stale') readings.current = []; // force a brand-new fix
        update({ message: err.status === 0 ? 'Weak connection — retrying…' : err.message });
        await sleep(delay);
      }
    }
  }, [bestFresh, startTracking, stopTracking]);

  return { state, startTracking, stopTracking, submit, reset };
}
