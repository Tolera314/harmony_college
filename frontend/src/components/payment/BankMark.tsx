'use client';

import React, { useEffect, useState } from 'react';
import { PaymentAccount, initialsOf } from '@/src/lib/paymentAccounts';

const SIZES = {
  sm: 'w-7 h-7 rounded-md',
  md: 'w-9 h-9 rounded-lg',
  lg: 'w-11 h-11 rounded-xl',
} as const;

export interface BankMarkProps {
  account: Pick<PaymentAccount, 'name' | 'shortName' | 'color' | 'logo'>;
  size?: keyof typeof SIZES;
  className?: string;
}

/** A bank's logo on a white tile, or its initials on the brand colour when there is no logo. */
export function BankMark({ account, size = 'md', className = '' }: BankMarkProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [account.logo]);

  if (account.logo && !failed) {
    return (
      <span className={`${SIZES[size]} shrink-0 inline-flex bg-white border border-black/5 overflow-hidden ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={account.logo}
          alt=""
          className="w-full h-full object-contain p-1"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  const initials = initialsOf(account);
  return (
    <span
      aria-hidden="true"
      className={`${SIZES[size]} shrink-0 inline-flex items-center justify-center font-bold text-white leading-none ${
        initials.length >= 3 ? 'text-[10px]' : 'text-xs'
      } ${className}`}
      style={{ backgroundColor: account.color }}
    >
      {initials}
    </span>
  );
}
