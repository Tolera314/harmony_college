'use client';

import { useCallback, useEffect, useState } from 'react';

export type ViewMode = 'cards' | 'rows';

/**
 * Cards ⇄ rows (table) switch, remembered per list in localStorage so each
 * page reopens the way the user left it.
 */
export function useViewMode(storageKey: string, initial: ViewMode = 'cards') {
  const key = `view-mode:${storageKey}`;
  const [mode, setMode] = useState<ViewMode>(initial);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved === 'cards' || saved === 'rows') setMode(saved);
    } catch { /* storage unavailable */ }
  }, [key]);

  const choose = useCallback((m: ViewMode) => {
    setMode(m);
    try { localStorage.setItem(key, m); } catch { /* storage unavailable */ }
  }, [key]);

  return [mode, choose] as const;
}
