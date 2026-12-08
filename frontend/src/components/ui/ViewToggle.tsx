'use client';

import React from 'react';
import { LayoutGrid, Rows3 } from 'lucide-react';
import type { ViewMode } from '@/src/hooks/useViewMode';

/** Cards / Rows switch used above every card list. */
export function ViewToggle({ value, onChange, className = '' }: {
  value: ViewMode;
  onChange: (m: ViewMode) => void;
  className?: string;
}) {
  const opts: { id: ViewMode; label: string; icon: React.ReactNode }[] = [
    { id: 'cards', label: 'Cards', icon: <LayoutGrid className="w-4 h-4" /> },
    { id: 'rows',  label: 'Rows',  icon: <Rows3 className="w-4 h-4" /> },
  ];
  return (
    <div role="group" aria-label="Layout"
      className={`inline-flex items-center gap-1 p-1 bg-(--hover-overlay) rounded-xl border border-(--border-default) shrink-0 ${className}`}>
      {opts.map(o => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={value === o.id} title={`${o.label} view`}
          className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
            value === o.id
              ? 'bg-(--brand-gold) text-(--text-inverse) font-semibold shadow-sm'
              : 'text-(--text-muted) hover:text-(--text-primary)'
          }`}>
          {o.icon}
          <span className="text-xs font-sans hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
