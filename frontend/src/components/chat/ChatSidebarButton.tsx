'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import { MessageCircle } from 'lucide-react';
import { useSocket } from '../../context/SocketContext';
import { messagingApi } from '../../lib/messagingApi';

interface ChatSidebarButtonProps {
  isActive?: boolean;
  onClick: () => void;
  variant?: 'compact' | 'expanded';
  accent?: string;
}

export function ChatSidebarButton({
  isActive = false,
  onClick,
  variant = 'expanded',
  accent = '#E9C349',
}: ChatSidebarButtonProps) {
  const { onNewMessage, onRead, onMessageStatus, connected } = useSocket();
  const [unread, setUnread] = useState(0);

  const fetchUnread = useCallback(() => {
    messagingApi.getUnreadCount()
      .then(res => {
        setUnread(res.total ?? 0);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchUnread();
  }, [fetchUnread, connected]);

  useEffect(() => {
    if (isActive) {
      setUnread(0);
    } else {
      fetchUnread();
    }
  }, [isActive, fetchUnread]);

  useEffect(() => {
    const offMsg = onNewMessage(() => {
      if (!isActive) {
        setUnread(n => n + 1);
      }
    });
    const offRead = onRead(() => {
      fetchUnread();
    });
    const offStatus = onMessageStatus(() => {
      fetchUnread();
    });
    return () => {
      offMsg();
      offRead();
      offStatus();
    };
  }, [onNewMessage, onRead, onMessageStatus, isActive, fetchUnread]);

  return (
    <motion.button
      onClick={onClick}
      whileTap={{ scale: 0.98 }}
      className={`relative w-full flex items-center gap-3 h-10 px-3 text-left rounded-lg font-sans text-sm font-medium transition-colors cursor-pointer ${
        isActive ? 'ds-nav-item-active ds-nav-item-active-pill font-semibold' : 'ds-nav-item hover:bg-(--hover-overlay)'
      }`}
      aria-label="Messages"
    >
      <MessageCircle className="w-[18px] h-[18px] shrink-0" />
      {variant === 'expanded' && (
        <span className="truncate flex-1">Messages</span>
      )}
      {unread > 0 && !isActive && (
        <span
          className="shrink-0 min-w-5 h-5 px-1.5 rounded-md flex items-center justify-center text-[10px] font-semibold text-(--text-inverse)"
          style={{ backgroundColor: accent }}
        >
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </motion.button>
  );
}
