'use client';

import React from 'react';
import { motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { GESTURE } from '@/src/lib/motion';

export interface CardProps {
  children: React.ReactNode;
  className?: string;
  hoverable?: boolean;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({ children, className = '', hoverable, onClick }) => {
  const reduced = useReducedMotion();
  // Only cards you can click lift on hover; others stay still.
  const interactive = hoverable ?? !!onClick;
  // A padding passed in className replaces the default instead of fighting it.
  const padding = /(^|\s)p-(\d|\[)/.test(className) ? '' : 'p-5 sm:p-6';

  return (
    <motion.div
      whileHover={interactive && !reduced ? GESTURE.cardHover : undefined}
      onClick={onClick}
      className={`ds-card rounded-2xl border shadow-sm transition-shadow ${padding} ${
        interactive ? 'hover:shadow-md' : ''
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </motion.div>
  );
};
