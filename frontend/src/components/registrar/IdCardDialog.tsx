'use client';

/** Student ID card preview with the three print layouts. */

import React, { useState } from 'react';
import { PdfPreviewDialog } from '../ui/PdfPreviewDialog';
import type { IdCardData, IdCardLayout } from '@/src/utils/pdf/idCardPdf';

const LAYOUTS: { id: IdCardLayout; label: string; hint: string }[] = [
  { id: 'a4',        label: 'A4 · front + back', hint: '4 cards per sheet, front and back side by side' },
  { id: 'a4-duplex', label: 'A4 · double-sided', hint: '8 per sheet; backs mirrored for duplex printing' },
  { id: 'card',      label: 'Card printer',      hint: 'One CR80 card per page (front, then back)' },
];

const fileName = (d: IdCardData[], layout: IdCardLayout) => {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, '_');
  return d.length === 1 ? `IDCard_${safe(d[0].studentId)}_${safe(d[0].fullName)}_${layout}.pdf` : `IDCards_${d.length}_${layout}.pdf`;
};

export function IdCardDialog({ cards, onClose }: { cards: IdCardData[] | null; onClose: () => void }) {
  const [layout, setLayout] = useState<IdCardLayout>('a4');

  return (
    <PdfPreviewDialog
      open={!!cards && cards.length > 0}
      onClose={onClose}
      title={cards && cards.length === 1 ? `ID card — ${cards[0].fullName}` : `${cards?.length ?? 0} student ID cards`}
      data={cards}
      deps={[layout]}
      build={async d => (await import('@/src/utils/pdf/idCardPdf')).buildIdCardPdf(d, layout)}
      fileName={d => fileName(d, layout)}
      aspect={layout === 'card' ? 85.6 / 53.98 : 210 / 297}
      note="Print at 100% (actual size) so cards come out at the standard 85.6 × 54 mm. Cut along the grey lines."
      toolbar={
        <div role="radiogroup" aria-label="Print layout" className="flex flex-wrap gap-2">
          {LAYOUTS.map(l => (
            <button key={l.id} type="button" role="radio" aria-checked={layout === l.id} title={l.hint}
              onClick={() => setLayout(l.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                layout === l.id
                  ? 'bg-(--accent-gold-subtle) border-(--accent-gold-border) text-(--brand-gold)'
                  : 'border-(--border-default) text-(--text-secondary) hover:text-(--text-primary)'}`}>
              {l.label}
            </button>
          ))}
        </div>
      }
    />
  );
}

/** Maps a registrar student row to card data. */
export function idCardFromStudent(s: {
  studentId: string; admittedAt?: string | null; programType?: string | null;
  user: { fullName: string; phone?: string | null; studentProfile?: { profilePictureUrl?: string | null; programType?: string | null } | null };
  program?: { name: string } | null; department?: { name: string } | null;
}): IdCardData {
  return {
    studentId: s.studentId,
    fullName: s.user.fullName,
    program: s.program?.name ?? null,
    department: s.department?.name ?? null,
    programType: s.programType ?? s.user.studentProfile?.programType ?? null,
    photoUrl: s.user.studentProfile?.profilePictureUrl ?? null,
    issuedAt: new Date(),
  };
}
