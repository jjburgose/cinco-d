'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

export interface WorkspaceTabItem {
  id: string;
  label: string;
  tooltip?: string;
  icon: LucideIcon;
  pinned?: boolean;
  badgeCount?: number;
}

export interface WorkspaceTabsConfig {
  tabs: WorkspaceTabItem[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs?: (keepTabId: string) => void;
  onCloseAllTabs?: () => void;
}

export function WorkspaceTabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseAllTabs,
}: WorkspaceTabsConfig) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeBtnRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const closableTabs = tabs.filter((t) => !t.pinned);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  const updateScrollArrows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollArrows();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateScrollArrows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tabs.length, updateScrollArrows]);

  useEffect(() => {
    activeBtnRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    });
    const timer = window.setTimeout(updateScrollArrows, 220);
    return () => window.clearTimeout(timer);
  }, [activeTabId, tabs.length, updateScrollArrows]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  function scrollByAmount(delta: number) {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  }

  return (
    <div
      role="tablist"
      data-tour="workspace-tabs"
      aria-label="Pestañas de navegación abiertas"
      className="flex items-end gap-1 border-b border-slate-200 bg-slate-100/95 px-3 pt-2 backdrop-blur sm:px-5"
    >
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByAmount(-220)}
          title="Desplazar pestañas a la izquierda"
          aria-label="Desplazar pestañas a la izquierda"
          className="mb-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}

      <div
        ref={scrollRef}
        onScroll={updateScrollArrows}
        className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === activeTabId;

          return (
            <div
              key={tab.id}
              ref={isActive ? activeBtnRef : undefined}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              title={tab.tooltip ?? tab.label}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTab(tab.id);
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1 && !tab.pinned) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              className={`group relative flex shrink-0 cursor-pointer select-none items-center gap-2 rounded-t-xl border px-3 py-2 text-xs transition ${
                isActive
                  ? '-mb-px border-slate-200 border-b-slate-50 border-t-2 bg-slate-50 font-bold text-slate-900 shadow-2xs'
                  : 'border-slate-200/80 border-b-transparent bg-white/70 font-medium text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
              style={isActive ? { borderTopColor: 'var(--brand-primary)' } : undefined}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  isActive ? '' : 'text-slate-400 group-hover:text-slate-600'
                }`}
                style={isActive ? { color: 'var(--brand-primary)' } : undefined}
              />

              <span className="max-w-[165px] truncate">{tab.label}</span>

              {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                    isActive
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {tab.badgeCount}
                </span>
              )}

              {!tab.pinned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  title={`Cerrar ${tab.label}`}
                  aria-label={`Cerrar pestaña ${tab.label}`}
                  className={`-mr-1 rounded-md p-0.5 transition ${
                    isActive
                      ? 'text-slate-400 hover:bg-slate-200/80 hover:text-slate-800'
                      : 'text-slate-400 opacity-75 hover:bg-slate-200/80 hover:text-slate-800 group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByAmount(220)}
          title="Desplazar pestañas a la derecha"
          aria-label="Desplazar pestañas a la derecha"
          className="mb-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      )}

      {closableTabs.length >= 2 && (onCloseOtherTabs || onCloseAllTabs) && (
        <div ref={menuRef} className="relative mb-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            title="Opciones de pestañas"
            aria-label="Opciones de pestañas"
            aria-expanded={menuOpen}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{closableTabs.length}</span>
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
              {activeTab && !activeTab.pinned && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onCloseTab(activeTab.id);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5 text-slate-400" />
                  Cerrar pestaña actual
                </button>
              )}
              {onCloseOtherTabs && activeTab && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onCloseOtherTabs(activeTab.id);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5 text-slate-400" />
                  Cerrar otras pestañas
                </button>
              )}
              {onCloseAllTabs && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onCloseAllTabs();
                  }}
                  className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <XCircle className="h-3.5 w-3.5 text-rose-500" />
                  Cerrar todas las pestañas
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
