'use client';

import type { LucideIcon } from 'lucide-react';

export interface FormTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
  hasError?: boolean;
  disabled?: boolean;
  disabledTitle?: string;
}

interface FormTabsProps {
  tabs: FormTabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  dark?: boolean;
}

export function FormTabs({ tabs, activeTab, onChange, dark = false }: FormTabsProps) {
  return (
    <div
      role="tablist"
      data-tour="form-tabs"
      className={`flex flex-wrap gap-1.5 border-b pb-3 ${
        dark ? 'border-slate-800' : 'border-slate-200'
      }`}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = tab.id === activeTab;
        const isDisabled = Boolean(tab.disabled) && !isActive;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-disabled={isDisabled}
            disabled={isDisabled}
            title={isDisabled ? tab.disabledTitle : undefined}
            onClick={() => {
              if (!isDisabled) onChange(tab.id);
            }}
            className={`relative inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              isDisabled
                ? 'cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-400'
                : isActive
                  ? dark
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-white shadow-sm'
                  : dark
                    ? 'border border-slate-800 bg-slate-900/70 text-slate-300 hover:bg-slate-800'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
            style={
              isActive && !dark ? { backgroundColor: 'var(--brand-primary)' } : undefined
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{tab.label}</span>
            {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  isActive ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-800'
                }`}
              >
                {tab.badgeCount}
              </span>
            )}
            {tab.hasError && (
              <span
                title="Hay campos con error en esta pestaña"
                className="h-2 w-2 rounded-full bg-red-500 ring-2 ring-white"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
