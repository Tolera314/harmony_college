'use client';

import React, { useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, Check } from 'lucide-react';
import { PaymentAccount, usePaymentAccounts } from '@/src/lib/paymentAccounts';
import { BankMark } from './BankMark';
import { AccountCard } from './AccountCard';

export interface PaymentMethodPickerProps {
  /** The selected account's id (or name, when valueBy="name"). */
  value: string | null;
  onChange: (account: PaymentAccount) => void;
  /** Which field identifies the selection. Default "id". */
  valueBy?: 'id' | 'name';
  label?: string;
  required?: boolean;
  className?: string;
}

/** Bank/wallet logo buttons; picking one shows its account card underneath. */
export function PaymentMethodPicker({
  value, onChange, valueBy = 'id', label = 'Payment method', required = true, className = '',
}: PaymentMethodPickerProps) {
  const { accounts, loading } = usePaymentAccounts();
  const reduced = useReducedMotion();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectedIndex = accounts.findIndex(a => a[valueBy] === value);
  const selected = selectedIndex >= 0 ? accounts[selectedIndex] : null;

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + accounts.length) % accounts.length;
    onChange(accounts[next]);
    refs.current[next]?.focus();
  };

  const heading = (
    <p className="text-[11px] font-bold uppercase tracking-widest text-(--text-muted)">
      {label} {required && <span className="text-(--status-danger)">*</span>}
    </p>
  );

  if (loading) {
    return (
      <div className={`space-y-2 ${className}`}>
        {heading}
        <div className="grid grid-cols-2 min-[360px]:grid-cols-3 sm:grid-cols-5 gap-2" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-[76px] rounded-xl border border-(--border-default) bg-(--bg-input) animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (accounts.length === 0) {
    return (
      <div className={`space-y-2 ${className}`}>
        {heading}
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-(--status-warning)">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="text-xs font-medium">Payment details are not available right now. Please call us to ask where to pay.</p>
        </div>
      </div>
    );
  }

  // Roving tab stop: the selected button, or the first one when nothing is selected
  const tabStop = selectedIndex >= 0 ? selectedIndex : 0;

  return (
    <div className={`space-y-3 ${className}`}>
      {heading}
      <div
        role="radiogroup"
        aria-label={label}
        aria-required={required}
        className="grid grid-cols-2 min-[360px]:grid-cols-3 sm:grid-cols-5 gap-2"
      >
        {accounts.map((a, i) => {
          const isSel = i === selectedIndex;
          return (
            <button
              key={a.id}
              ref={el => { refs.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={isSel}
              aria-label={a.name}
              title={a.name}
              tabIndex={i === tabStop ? 0 : -1}
              onClick={() => onChange(a)}
              onKeyDown={e => onKeyDown(e, i)}
              className={`relative flex flex-col items-center gap-1.5 px-2 py-3 rounded-xl border transition-all duration-200 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-gold/60 ${
                isSel
                  ? 'border-gold bg-gold/10 shadow-md shadow-gold/10'
                  : 'border-(--border-default) bg-(--bg-input) hover:-translate-y-px hover:border-(--border-strong)'
              }`}
            >
              {isSel && (
                <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-gold inline-flex items-center justify-center">
                  <Check className="w-2.5 h-2.5 text-black" strokeWidth={3} />
                </span>
              )}
              <BankMark account={a} size="md" />
              <span className="max-w-full text-[11px] font-semibold truncate text-(--text-primary)">{a.shortName}</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {selected && (
          <motion.div
            key={selected.id}
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <p className="mb-2 text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">
              Send payment to Harmony College
            </p>
            <AccountCard account={selected} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
