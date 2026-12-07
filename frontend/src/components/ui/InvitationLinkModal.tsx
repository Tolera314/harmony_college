'use client';

/**
 * InvitationLinkModal — shows a freshly issued invitation link when the browser
 * refuses programmatic clipboard access (e.g. Safari after a network round-trip),
 * so the inviter can still copy it with a direct click.
 */

import React from 'react';
import { CheckCircle2, Copy } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { copyText } from '../../lib/clipboard';

export interface InvitationLinkModalProps {
  /** Invitation being shown; null closes the modal. */
  invitation: { email: string; link: string } | null;
  onClose: () => void;
  onCopied: (ok: boolean) => void;
}

export const InvitationLinkModal: React.FC<InvitationLinkModalProps> = ({ invitation, onClose, onCopied }) => (
  <Modal isOpen={!!invitation} onClose={onClose} title="Invitation Link" maxWidth="max-w-lg">
    {invitation && (
      <div className="space-y-4 font-sans text-xs">
        <div className="p-3 bg-(--status-success-bg) border border-(--border-default) rounded-xl text-(--status-success) flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Invitation link created for {invitation.email}. No email was sent — copy the link and share it securely.</span>
        </div>
        <div className="flex gap-2">
          <input
            readOnly
            value={invitation.link}
            onFocus={e => e.currentTarget.select()}
            aria-label="Invitation link"
            className="flex-1 px-3 py-2 bg-(--bg-base) border border-(--border-default) rounded-xl font-mono text-[11px] text-(--text-primary) focus:outline-none"
          />
          <Button variant="gold" size="sm" icon={<Copy className="w-3.5 h-3.5" />} onClick={async () => onCopied(await copyText(invitation.link))}>
            Copy Link
          </Button>
        </div>
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
        </div>
      </div>
    )}
  </Modal>
);
