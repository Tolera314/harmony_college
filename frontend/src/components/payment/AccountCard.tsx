'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Landmark, Smartphone } from 'lucide-react';
import { PaymentAccount, copyText, digitsOnly, groupDigits } from '@/src/lib/paymentAccounts';
import { BankMark } from './BankMark';

export interface AccountCardProps {
  account: PaymentAccount;
  /** Show the Copy button on the card. */
  controls?: boolean;
  className?: string;
}

type CopyState = 'idle' | 'ok' | 'fail';

/** Mixes the brand colour with transparency, so the card is a tinted glass panel in both themes. */
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/**
 * A Harmony College payment account, shown as a glass card with a bank card's size and shape.
 * Students copy the account number straight from the card.
 */
export function AccountCard({ account, controls = true, className = '' }: AccountCardProps) {
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };

  // A different bank starts idle again
  useEffect(() => { setCopy('idle'); clearTimer(); }, [account.id]);
  useEffect(() => clearTimer, []);

  const digits = digitsOnly(account.accountNumber);
  const hasNumber = digits.length > 0;
  const isMobile = account.type === 'mobile';

  const onCopy = async () => {
    const ok = await copyText(digits);
    setCopy(ok ? 'ok' : 'fail');
    clearTimer();
    timer.current = setTimeout(() => setCopy('idle'), 2000);
  };

  return (
    <div className={`w-full max-w-sm ${className}`}>
      <div
        className="@container relative w-full aspect-[1.586/1] rounded-2xl p-5 overflow-hidden border backdrop-blur-md shadow-(--shadow-card) flex flex-col justify-between"
        style={{
          background: `linear-gradient(135deg, ${tint(account.color, 24)} 0%, ${tint(account.color, 10)} 55%, ${tint(account.color, 4)} 100%)`,
          borderColor: tint(account.color, 45),
        }}
      >
        {/* Soft glass highlights */}
        <span aria-hidden className="pointer-events-none absolute -top-20 -right-16 w-52 h-52 rounded-full blur-3xl"
          style={{ backgroundColor: tint(account.color, 30) }} />
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-(--hover-overlay) to-transparent" />

        {/* Bank */}
        <div className="relative flex items-center gap-3 min-w-0">
          <BankMark account={account} size="lg" />
          <div className="min-w-0">
            <p className="font-semibold text-sm leading-tight text-(--text-primary) line-clamp-2">{account.name}</p>
            <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">
              {isMobile ? <Smartphone className="w-3 h-3" /> : <Landmark className="w-3 h-3" />}
              {isMobile ? 'Mobile money' : 'Bank transfer'}
            </p>
          </div>
        </div>

        {/* Account number + copy */}
        <div className="relative">
          <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted) mb-1">
            {isMobile ? 'Wallet number' : 'Account number'}
          </p>
          {hasNumber ? (
            <div className="flex items-center gap-2">
              <p className="flex-1 min-w-0 font-mono font-bold leading-tight tracking-[0.12em] break-all text-(--text-primary) text-[5.6cqw]">
                {isMobile ? account.accountNumber.trim() : groupDigits(account.accountNumber)}
              </p>
              {controls && (
                <button
                  type="button"
                  onClick={onCopy}
                  aria-label="Copy account number"
                  title="Copy account number"
                  className={`shrink-0 inline-flex items-center justify-center gap-1.5 h-9 w-9 @[17rem]:w-[6.5rem] rounded-lg border text-xs font-semibold backdrop-blur-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 ${
                    copy === 'ok'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-(--status-success)'
                      : 'border-gold/50 bg-gold/15 text-(--gold-ink) hover:bg-gold/25'
                  }`}
                >
                  {copy === 'ok' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span className="hidden @[17rem]:inline">{copy === 'ok' ? 'Copied!' : 'Copy'}</span>
                </button>
              )}
            </div>
          ) : (
            <p className="text-sm font-semibold text-(--text-secondary)">Ask the Finance Office for this account number.</p>
          )}
        </div>

        {/* Holder */}
        <div className="relative flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">Account name</p>
            <p className="text-sm font-semibold uppercase tracking-wide truncate text-(--text-primary)">{account.accountName}</p>
          </div>
          <span className="shrink-0 text-sm font-black italic tracking-wide" style={{ color: account.color }}>{account.shortName}</span>
        </div>
      </div>

      {copy === 'fail' && (
        <p className="mt-1.5 text-xs text-(--status-danger)">Could not copy. Please copy it by hand.</p>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {copy === 'ok' ? 'Account number copied.' : copy === 'fail' ? 'Could not copy the account number.' : ''}
      </span>
    </div>
  );
}
