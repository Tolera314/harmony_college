'use client';

/**
 * Shared dashboard navigation used by every role:
 *  - a fixed left sidebar on desktop (lg and up) listing every page
 *  - a slide-in drawer on smaller screens (opened from the ☰ button in the header)
 *
 * Each role passes its own items; the look and behaviour are identical everywhere.
 */

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, LogOut, Settings, X } from 'lucide-react';
import { ChatSidebarButton } from '../chat/ChatSidebarButton';

export interface DashNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  badgeVariant?: 'gold' | 'rose' | 'amber' | 'emerald';
  group?: string;
  /** Items sharing a section key are shown together under one collapsible heading (see `sections`). */
  section?: string;
  locked?: boolean;
}

export interface DashNavSection {
  label: string;
  icon: React.ReactNode;
}

export interface DashboardNavProps<T extends string = string> {
  items: DashNavItem<T>[];
  activeTab: T;
  onSelect: (tab: T) => void;
  /** Unused; kept so existing callers still type-check. */
  primaryCount?: number;
  drawerOpen: boolean;
  onDrawerClose: () => void;
  /** Short role label shown under "Harmony" in the drawer, e.g. "Registrar". */
  roleLabel: string;
  /** Optional context line in the drawer header (department, semester…). */
  context?: React.ReactNode;
  profile?: { name?: string; avatar?: string; meta?: string };
  groupLabels?: Record<string, string>;
  /** Collapsible sections, keyed by DashNavItem.section. */
  sections?: Record<string, DashNavSection>;
  showMessages?: boolean;
  showSettings?: boolean;
  onLogout?: () => void;
}

const BADGE_STYLES: Record<string, string> = {
  gold:    'bg-(--accent-gold-subtle) text-(--brand-gold) border-(--accent-gold-border)',
  rose:    'bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)',
  amber:   'bg-(--status-warning-bg) text-(--status-warning) border-(--status-warning-border)',
  emerald: 'bg-(--status-success-bg) text-(--status-success) border-(--status-success-border)',
};

function NavBadge({ value, variant = 'gold' }: { value: string; variant?: string }) {
  return (
    <span className={`ml-auto shrink-0 inline-flex items-center h-5 px-1.5 rounded-md border text-[10px] font-semibold leading-none ${BADGE_STYLES[variant] ?? BADGE_STYLES.gold}`}>
      {value}
    </span>
  );
}

function initials(name?: string) {
  return (name ?? '').split(' ').map(n => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'HC';
}

export function DashboardNav<T extends string>({
  items, activeTab, onSelect, drawerOpen, onDrawerClose,
  roleLabel, context, profile, groupLabels, sections, showMessages = true, showSettings = true, onLogout,
}: DashboardNavProps<T>) {
  // Close the drawer on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDrawerClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onDrawerClose]);

  // Collapsible sections: the one holding the open page is always expanded.
  const activeSection = items.find(i => i.id === activeTab)?.section;
  const [openSections, setOpenSections] = useState<Set<string>>(() => new Set(activeSection ? [activeSection] : []));
  useEffect(() => {
    if (activeSection) setOpenSections(s => (s.has(activeSection) ? s : new Set(s).add(activeSection)));
  }, [activeSection]);
  const toggleSection = (key: string) => setOpenSections(s => {
    const n = new Set(s);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });

  const select = (id: T, locked?: boolean) => {
    if (locked) return;
    onSelect(id);
    onDrawerClose();
  };

  // Group items for the drawer (keeps original order of groups)
  const groups: { key: string; items: DashNavItem<T>[] }[] = [];
  for (const item of items) {
    const key = item.group ?? '';
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, items: [] }; groups.push(g); }
    g.items.push(item);
  }

  const itemClass = (active: boolean, locked?: boolean) =>
    `relative w-full flex items-center gap-3 h-10 px-3 rounded-lg text-left text-sm font-medium transition-colors ${
      active
        ? 'ds-nav-item-active ds-nav-item-active-pill font-semibold'
        : 'ds-nav-item hover:bg-(--hover-overlay)'
    } ${locked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`;

  const renderItem = (item: DashNavItem<T>, nested = false) => (
    <button
      key={item.id}
      onClick={() => select(item.id, item.locked)}
      aria-current={activeTab === item.id ? 'page' : undefined}
      disabled={item.locked}
      className={`${itemClass(activeTab === item.id, item.locked)} ${nested ? 'h-9! text-[13px]!' : ''}`}
    >
      <span className={`${nested ? '[&>svg]:w-4 [&>svg]:h-4' : '[&>svg]:w-[18px] [&>svg]:h-[18px]'} shrink-0`}>{item.icon}</span>
      <span className="truncate">{item.label}</span>
      {item.badge && <NavBadge value={item.badge} variant={item.badgeVariant} />}
    </button>
  );

  const panel = (closeable: boolean) => (
    <>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 h-16 border-b border-(--border-subtle) shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/logo2.jpg" alt="Harmony College" className="w-9 h-9 rounded-full object-cover border-2 border-(--accent-gold-border) shrink-0" />
          <div className="min-w-0">
            <p className="font-serif text-base font-bold leading-tight text-(--text-primary)">Harmony</p>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-(--brand-gold) truncate">{roleLabel}</p>
          </div>
        </div>
        {closeable && (
          <button
            onClick={onDrawerClose}
            aria-label="Close navigation"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay) transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {context && (
        <div className="mx-3 mt-3 px-3 py-2.5 rounded-lg border border-(--border-subtle) bg-(--hover-overlay) text-xs text-(--text-secondary)">
          {context}
        </div>
      )}

      {/* Items */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {groups.map(g => (
          <div key={g.key || 'main'}>
            {g.key && (
              <p className="px-3 mb-1 text-[11px] font-semibold uppercase tracking-wider text-(--text-faint)">
                {groupLabels?.[g.key] ?? g.key}
              </p>
            )}
            <div className="space-y-0.5">
              {g.items.map((item, idx) => {
                if (!item.section || !sections?.[item.section]) return renderItem(item);
                // Render a section once, at its first item.
                if (g.items.findIndex(x => x.section === item.section) !== idx) return null;
                const key = item.section;
                const sec = sections[key];
                const children = g.items.filter(x => x.section === key);
                const open = openSections.has(key);
                const holdsActive = children.some(c => c.id === activeTab);
                const panelId = `nav-sec-${key}-${closeable ? 'd' : 's'}`;
                const badges = children.filter(c => c.badge);
                return (
                  <div key={`sec-${key}`}>
                    <button
                      type="button"
                      onClick={() => toggleSection(key)}
                      aria-expanded={open}
                      aria-controls={panelId}
                      className={`relative w-full flex items-center gap-3 h-10 px-3 rounded-lg text-left text-sm transition-colors cursor-pointer hover:bg-(--hover-overlay) ${
                        holdsActive && !open ? 'ds-nav-item-active font-semibold' : 'ds-nav-item font-medium'
                      }`}
                    >
                      <span className="[&>svg]:w-[18px] [&>svg]:h-[18px] shrink-0">{sec.icon}</span>
                      <span className="truncate">{sec.label}</span>
                      {!open && badges.length > 0 && <NavBadge value={badges[0].badge!} variant={badges[0].badgeVariant} />}
                      <ChevronDown className={`w-4 h-4 shrink-0 text-(--text-muted) transition-transform ${!open && badges.length ? '' : 'ml-auto'} ${open ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div
                          id={panelId}
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18 }}
                          className="overflow-hidden"
                        >
                          <div className="relative ml-[21px] pl-3 mt-0.5 space-y-0.5 border-l border-(--border-subtle)">
                            {children.map(c => renderItem(c, true))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="border-t border-(--border-subtle) px-3 py-3 space-y-0.5 shrink-0">
        {showMessages && (
          <ChatSidebarButton
            variant="expanded"
            accent="#E9C349"
            isActive={activeTab === ('messages' as T)}
            onClick={() => select('messages' as T)}
          />
        )}
        {showSettings && (
          <button onClick={() => select('settings' as T)} className={itemClass(activeTab === ('settings' as T))}>
            <Settings className="w-[18px] h-[18px] shrink-0" /> Settings
          </button>
        )}
        {onLogout && (
          <button
            onClick={() => { if (closeable) onDrawerClose(); onLogout(); }}
            className="w-full flex items-center gap-3 h-10 px-3 rounded-lg text-sm font-medium text-(--status-danger) hover:bg-(--status-danger-bg) transition-colors cursor-pointer"
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" /> Log Out
          </button>
        )}
        {profile?.name && (
          <div className="flex items-center gap-3 px-2 pt-3 mt-2 border-t border-(--border-subtle)">
            {profile.avatar && !profile.avatar.includes('/logo2.jpg') ? (
              <img src={profile.avatar} alt={profile.name} className="w-9 h-9 rounded-full object-cover border-2 border-(--accent-gold-border) shrink-0" />
            ) : (
              <span className="w-9 h-9 rounded-full shrink-0 inline-flex items-center justify-center text-xs font-bold bg-(--accent-gold-subtle) text-(--brand-gold) border-2 border-(--accent-gold-border)">
                {initials(profile.name)}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate text-(--text-primary)">{profile.name}</p>
              {profile.meta && <p className="text-xs truncate text-(--text-muted)">{profile.meta}</p>}
            </div>
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* ── Desktop sidebar ─────────────────────────────────────────────── */}
      <aside
        aria-label={`${roleLabel} navigation`}
        className="hidden lg:flex fixed top-0 left-0 bottom-0 z-40 w-64 flex-col bg-(--bg-sidebar) border-r border-(--border-default) backdrop-blur-xl"
      >
        {panel(false)}
      </aside>

      {/* ── Drawer (below lg) ───────────────────────────────────────────── */}
      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div
              key="nav-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onDrawerClose}
              className="lg:hidden fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm"
              aria-hidden="true"
            />
            <motion.aside
              key="nav-drawer"
              aria-label={`${roleLabel} navigation`}
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className="lg:hidden fixed top-0 left-0 bottom-0 z-[61] w-72 max-w-[85vw] flex flex-col bg-(--bg-modal) border-r border-(--border-default) shadow-2xl"
            >
              {panel(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
