'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Eye,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  type LucideIcon,
} from 'lucide-react';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { HelpTourButton, type HelpTourMenuConfig } from '@/components/help-tour';
import {
  WorkspaceTabBar,
  type WorkspaceTabsConfig,
} from '@/components/layout/workspace-tab-bar';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

export interface SidebarNavTrailingAction {
  icon: LucideIcon;
  active?: boolean;
  title: string;
  ariaLabel: string;
  activeClassName?: string;
  onClick: () => void;
}

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
  disabled?: boolean;
  disabledLabel?: string;
  trailingAction?: SidebarNavTrailingAction;
}

export interface SidebarAccordionGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  defaultOpen?: boolean;
  directItemId?: string;
  isActiveOverride?: boolean;
  activeItemLabelOverride?: string;
  badgeCountOverride?: number;
  headerContent?: ReactNode;
  items: SidebarNavItem[];
  middleContent?: ReactNode;
  subSectionLabel?: string;
  subItems?: SidebarNavItem[];
}

interface AccordionSidebarShellProps {
  brandTitle: string;
  brandSubtitle?: string;
  brandLogoUrl?: string | null;
  brandBadge?: string;
  groups: SidebarAccordionGroup[];
  activeItemId: string;
  onSelectItem: (itemId: string) => void;
  headerActions?: ReactNode;
  helpTour?: HelpTourMenuConfig;
  onNotificationNavigate?: (targetUrl: string) => void;
  workspaceTabs?: WorkspaceTabsConfig;
  theme?: 'brand' | 'dark';
  children: ReactNode;
}

export function AccordionSidebarShell({
  brandTitle,
  brandSubtitle,
  brandLogoUrl,
  brandBadge = '5D',
  groups,
  activeItemId,
  onSelectItem,
  headerActions,
  helpTour,
  onNotificationNavigate,
  workspaceTabs,
  theme = 'brand',
  children,
}: AccordionSidebarShellProps) {
  const isDark = theme === 'dark';
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const { rolePreview, exitRolePreview, setTenantSession } = useAuthStore();
  const [exitingPreview, setExitingPreview] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(true);

  async function handleExitRolePreview() {
    setExitingPreview(true);
    try {
      const restored = exitRolePreview();
      if (!restored) {
        const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
          '/api/auth/refresh',
          { method: 'POST' },
        );
        setTenantSession(refreshed.accessToken, refreshed.user);
      }
      toast.info('Vista de Administrador restaurada');
      if (pathname !== '/admin') {
        router.push('/admin');
      }
    } catch (err) {
      toast.error(
        'No se pudo restaurar la sesión de Administrador',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setExitingPreview(false);
    }
  }

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const g of groups) {
      if (g.directItemId) {
        init[g.id] = false;
        continue;
      }
      init[g.id] =
        g.defaultOpen !== false ||
        Boolean(g.isActiveOverride) ||
        g.items.some((it) => it.id === activeItemId) ||
        Boolean(g.subItems?.some((it) => it.id === activeItemId));
    }
    return init;
  });

  // Abrir automáticamente el grupo acordeón correspondiente solo cuando cambia el módulo activo
  const prevActiveIdRef = useRef(activeItemId);
  useEffect(() => {
    if (prevActiveIdRef.current === activeItemId) return;
    prevActiveIdRef.current = activeItemId;
    const ownerGroup = groups.find(
      (g) =>
        !g.directItemId &&
        (Boolean(g.isActiveOverride) ||
          g.items.some((it) => it.id === activeItemId) ||
          Boolean(g.subItems?.some((it) => it.id === activeItemId))),
    );
    if (ownerGroup) {
      setOpenGroups((prev) => (prev[ownerGroup.id] ? prev : { ...prev, [ownerGroup.id]: true }));
    }
  }, [activeItemId, groups]);

  const activeBreadcrumb = useMemo(() => {
    for (const g of groups) {
      if (g.directItemId && g.directItemId === activeItemId) {
        return { groupLabel: g.label, itemLabel: g.label, Icon: g.icon, isDirect: true };
      }
      const found =
        g.items.find((it) => it.id === activeItemId) ??
        g.subItems?.find((it) => it.id === activeItemId);
      if (found) {
        return { groupLabel: g.label, itemLabel: found.label, Icon: found.icon, isDirect: false };
      }
      if (g.isActiveOverride && g.activeItemLabelOverride) {
        return {
          groupLabel: g.label,
          itemLabel: g.activeItemLabelOverride,
          Icon: g.icon,
          isDirect: false,
        };
      }
    }
    return null;
  }, [groups, activeItemId]);

  function toggleGroup(groupId: string) {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  }

  function handleSelect(itemId: string) {
    onSelectItem(itemId);
    setMobileOpen(false);
  }

  const sidebarBgClass = isDark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900';

  const sidebarContent = (
    <div className={`flex h-full flex-col ${sidebarBgClass}`}>
      {/* Encabezado integrado al menú vertical (mismo fondo del menú + alto contraste) */}
      <div
        data-tour="sidebar-brand"
        className={`flex h-16 shrink-0 items-center gap-3 border-b px-4 ${
          isDark ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        {brandLogoUrl ? (
          <img
            src={brandLogoUrl}
            alt={brandTitle}
            className={`h-10 w-10 shrink-0 rounded-xl border object-contain p-1 shadow-xs ${
              isDark ? 'border-slate-700 bg-white' : 'border-slate-200 bg-white'
            }`}
          />
        ) : (
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white shadow-xs"
            style={{ backgroundColor: isDark ? '#2563EB' : 'var(--brand-primary)' }}
          >
            {brandBadge}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-sm font-extrabold leading-tight ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
            title={brandTitle}
          >
            {brandTitle}
          </p>
          {brandSubtitle && (
            <p
              className={`truncate text-[11px] font-medium ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
              title={brandSubtitle}
            >
              {brandSubtitle}
            </p>
          )}
        </div>

        {/* Botón ocultar menú en desktop */}
        <button
          type="button"
          data-tour="sidebar-toggle"
          onClick={() => setDesktopOpen(false)}
          title="Ocultar menú lateral"
          aria-label="Ocultar menú lateral"
          className={`hidden shrink-0 rounded-lg border p-1.5 transition lg:inline-flex ${
            isDark
              ? 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:bg-slate-800 hover:text-white'
              : 'border-slate-200 bg-slate-50/80 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>

        {/* Botón cerrar drawer en móvil */}
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Cerrar menú lateral"
          className={`rounded-lg p-1.5 transition lg:hidden ${
            isDark
              ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Grupos tipo acordeón */}
      <nav
        aria-label="Menú lateral de módulos"
        data-tour="sidebar-nav"
        className="flex-1 space-y-2 overflow-y-auto px-3 py-4"
      >
        {groups.map((group) => {
          const GroupIcon = group.icon;

          // Categoría de acceso directo (sin sub-entradas, ej. Dashboard)
          if (group.directItemId) {
            const isDirectActive = group.directItemId === activeItemId;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => handleSelect(group.directItemId!)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide transition ${
                  isDark
                    ? isDirectActive
                      ? 'border-blue-500 bg-blue-600 text-white shadow-sm'
                      : 'border-slate-800 bg-slate-900/50 text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    : isDirectActive
                      ? 'border-transparent text-white shadow-sm'
                      : 'border-slate-200/80 bg-slate-50/40 text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
                style={
                  isDirectActive && !isDark
                    ? { backgroundColor: 'var(--brand-primary)' }
                    : undefined
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <GroupIcon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{group.label}</span>
                </span>
                {typeof group.badgeCountOverride === 'number' && group.badgeCountOverride > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      isDirectActive
                        ? 'bg-white/25 text-white'
                        : isDark
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-slate-200/90 text-slate-700'
                    }`}
                  >
                    {group.badgeCountOverride}
                  </span>
                )}
              </button>
            );
          }

          const isOpen = Boolean(openGroups[group.id]);
          const hasActiveChild =
            Boolean(group.isActiveOverride) ||
            group.items.some((i) => i.id === activeItemId) ||
            Boolean(group.subItems?.some((i) => i.id === activeItemId));
          const groupBadgeTotal =
            typeof group.badgeCountOverride === 'number'
              ? group.badgeCountOverride
              : group.items.reduce((acc, it) => acc + (it.badgeCount ?? 0), 0) +
                (group.subItems?.reduce((acc, it) => acc + (it.badgeCount ?? 0), 0) ?? 0);

          const renderNavButton = (item: SidebarNavItem) => {
            const ItemIcon = item.icon;
            const isActive = item.id === activeItemId;
            const trailing = item.trailingAction;
            const TrailingIcon = trailing?.icon;

            if (trailing && TrailingIcon) {
              return (
                <div
                  key={item.id}
                  className={`group flex w-full items-center gap-1 rounded-lg pr-1 text-xs font-medium transition ${
                    item.disabled
                      ? isDark
                        ? 'text-slate-600'
                        : 'text-slate-400'
                      : isActive
                        ? isDark
                          ? 'bg-blue-600 font-semibold text-white shadow-sm'
                          : 'font-semibold text-white shadow-sm'
                        : isDark
                          ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          : 'text-slate-700 hover:bg-white hover:text-slate-900'
                  }`}
                  style={
                    isActive && !isDark
                      ? { backgroundColor: 'var(--brand-primary)' }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    disabled={item.disabled}
                    onClick={() => handleSelect(item.id)}
                    className={`flex min-w-0 flex-1 items-center justify-between gap-2 py-2 pl-3 pr-1 text-left ${
                      item.disabled ? 'cursor-not-allowed' : ''
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5 truncate">
                      <ItemIcon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isActive ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {item.badgeCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      trailing.onClick();
                    }}
                    title={trailing.title}
                    aria-label={trailing.ariaLabel}
                    aria-pressed={Boolean(trailing.active)}
                    className={`shrink-0 rounded-md p-1.5 transition ${
                      trailing.active
                        ? isActive
                          ? 'text-amber-300 hover:bg-white/15'
                          : trailing.activeClassName || 'text-amber-500 hover:bg-amber-50'
                        : isActive
                          ? 'text-white/60 opacity-75 hover:bg-white/15 hover:text-amber-200 hover:opacity-100'
                          : isDark
                            ? 'text-slate-500 opacity-60 hover:bg-slate-700 hover:text-amber-400 group-hover:opacity-100'
                            : 'text-slate-400 opacity-50 hover:bg-amber-50 hover:text-amber-500 group-hover:opacity-100'
                    }`}
                  >
                    <TrailingIcon
                      className={`h-3.5 w-3.5 ${
                        trailing.active
                          ? isActive
                            ? 'fill-amber-300 text-amber-300'
                            : 'fill-amber-400 text-amber-500'
                          : ''
                      }`}
                    />
                  </button>
                </div>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  item.disabled
                    ? isDark
                      ? 'cursor-not-allowed text-slate-600'
                      : 'cursor-not-allowed text-slate-400'
                    : isActive
                      ? isDark
                        ? 'bg-blue-600 font-semibold text-white shadow-sm'
                        : 'font-semibold text-white shadow-sm'
                      : isDark
                        ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        : 'text-slate-700 hover:bg-white hover:text-slate-900'
                }`}
                style={
                  isActive && !isDark
                    ? { backgroundColor: 'var(--brand-primary)' }
                    : undefined
                }
              >
                <span className="flex min-w-0 items-center gap-2.5 truncate">
                  <ItemIcon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                  <span
                    className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isActive ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.badgeCount}
                  </span>
                )}
                {item.disabled && item.disabledLabel && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-500">
                    {item.disabledLabel}
                  </span>
                )}
              </button>
            );
          };

          return (
            <div
              key={group.id}
              className={`overflow-hidden rounded-xl border transition ${
                isDark
                  ? hasActiveChild
                    ? 'border-blue-500/60 border-l-4 border-l-blue-500 bg-slate-900 shadow-sm'
                    : 'border-slate-800 bg-slate-900/50'
                  : hasActiveChild
                    ? 'border-slate-300 border-l-4 bg-white shadow-xs'
                    : 'border-slate-200/80 bg-slate-50/40'
              }`}
              style={
                hasActiveChild && !isDark
                  ? { borderLeftColor: 'var(--brand-primary)' }
                  : undefined
              }
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isOpen}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide transition ${
                  isDark
                    ? hasActiveChild
                      ? 'bg-blue-600/15 text-blue-300 hover:bg-blue-600/20'
                      : 'text-slate-300 hover:bg-slate-800/80'
                    : hasActiveChild
                      ? 'bg-blue-50/80 hover:bg-blue-50'
                      : 'text-slate-600 hover:bg-slate-100/80'
                }`}
                style={
                  hasActiveChild && !isDark
                    ? {
                        color: 'var(--brand-primary)',
                        backgroundColor: 'color-mix(in srgb, var(--brand-primary) 10%, white)',
                      }
                    : undefined
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <GroupIcon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{group.label}</span>
                  {hasActiveChild && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isDark ? 'bg-blue-400' : ''
                      }`}
                      style={!isDark ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                    />
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {!isOpen && groupBadgeTotal > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        hasActiveChild
                          ? isDark
                            ? 'bg-blue-500/30 text-blue-200'
                            : 'text-white'
                          : isDark
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-slate-200/90 text-slate-700'
                      }`}
                      style={
                        hasActiveChild && !isDark
                          ? { backgroundColor: 'var(--brand-primary)' }
                          : undefined
                      }
                    >
                      {groupBadgeTotal}
                    </span>
                  )}
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 opacity-80" />
                  ) : (
                    <ChevronRight className="h-4 w-4 opacity-80" />
                  )}
                </span>
              </button>

              {isOpen && (
                <div className={`space-y-1 px-2 pb-2 ${hasActiveChild ? 'pt-1.5' : ''}`}>
                  {group.headerContent && <div className="pb-1">{group.headerContent}</div>}
                  {group.items.map(renderNavButton)}
                  {group.middleContent && <div className="pt-1">{group.middleContent}</div>}
                  {group.subItems && group.subItems.length > 0 && (
                    <div
                      className={`mt-2 space-y-1 border-t pt-2 ${
                        isDark ? 'border-slate-800' : 'border-slate-200'
                      }`}
                    >
                      {group.subSectionLabel && (
                        <p
                          className={`px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            isDark ? 'text-slate-500' : 'text-slate-400'
                          }`}
                        >
                          {group.subSectionLabel}
                        </p>
                      )}
                      {group.subItems.map(renderNavButton)}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );

  const ActiveIcon = activeBreadcrumb?.Icon;

  return (
    <div
      className={`flex min-h-screen ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Sidebar fijo izquierdo en desktop (colapsable) */}
      {desktopOpen && (
        <aside
          className={`hidden w-72 shrink-0 border-r lg:block ${
            isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="sticky top-0 h-screen">{sidebarContent}</div>
        </aside>
      )}

      {/* Drawer móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className={`relative z-50 w-72 max-w-[85vw] shadow-2xl ${
              isDark ? 'bg-slate-950' : 'bg-white'
            }`}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-20">
          <header
            className={`flex h-16 items-center justify-between gap-4 border-b px-4 sm:px-6 ${
              isDark ? 'border-slate-800 bg-slate-900/95' : 'border-slate-200 bg-white/95'
            } backdrop-blur`}
          >
          <div className="flex min-w-0 items-center gap-3">
            {/* Botón móvil */}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menú lateral"
              className={`rounded-lg border p-2 lg:hidden ${
                isDark
                  ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Botón desktop para mostrar el menú cuando está oculto */}
            {!desktopOpen && (
              <button
                type="button"
                onClick={() => setDesktopOpen(true)}
                title="Mostrar menú lateral"
                aria-label="Mostrar menú lateral"
                className={`hidden items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition lg:inline-flex ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <PanelLeftOpen className="h-4 w-4" />
                <span>Menú</span>
              </button>
            )}

            {/* Identidad compacta SOLO cuando el menú está oculto en desktop o en móvil */}
            <div className={`flex min-w-0 items-center gap-2.5 ${desktopOpen ? 'lg:hidden' : ''}`}>
              {brandLogoUrl ? (
                <img
                  src={brandLogoUrl}
                  alt={brandTitle}
                  className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                />
              ) : (
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                  style={{ backgroundColor: isDark ? '#2563EB' : 'var(--brand-primary)' }}
                >
                  {brandBadge}
                </div>
              )}
              <span className="truncate text-sm font-bold">{brandTitle}</span>
            </div>

            {/* Miga de pan del módulo activo (sin duplicar nombre del colegio cuando el menú está visible) */}
            {activeBreadcrumb && (
              <div
                data-tour="topbar-breadcrumb"
                className={`hidden min-w-0 items-center gap-2 text-xs sm:flex ${
                  !desktopOpen
                    ? isDark
                      ? 'border-l border-slate-700 pl-3'
                      : 'border-l border-slate-200 pl-3'
                    : ''
                }`}
              >
                {ActiveIcon && (
                  <ActiveIcon
                    className={`h-4 w-4 shrink-0 ${
                      isDark ? 'text-blue-400' : 'text-slate-500'
                    }`}
                  />
                )}
                {!activeBreadcrumb.isDirect && (
                  <>
                    <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                      {activeBreadcrumb.groupLabel}
                    </span>
                    <span className={isDark ? 'text-slate-600' : 'text-slate-300'}>/</span>
                  </>
                )}
                <span
                  className={`truncate font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}
                >
                  {activeBreadcrumb.itemLabel}
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {helpTour && (
              <HelpTourButton
                config={helpTour}
                variant={isDark ? 'shell-dark' : 'shell-light'}
              />
            )}
            {!isDark && (
              <div data-tour="topbar-notifications">
                <NotificationBell onNavigateTarget={onNotificationNavigate} />
              </div>
            )}
            {headerActions}
          </div>
        </header>

          {!isDark && rolePreview && (
            <div className="border-b border-amber-200 bg-amber-50/95 px-4 py-2 sm:px-6">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-950">
                    <Eye className="h-3 w-3" />
                    Vista Previa de Rol
                  </span>
                  <span className="truncate font-semibold">
                    {rolePreview.roleName}
                    {rolePreview.targetUserName
                      ? ` · ${rolePreview.targetUserName}`
                      : ' · Perfil simulado con permisos del rol'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={exitingPreview}
                  onClick={() => void handleExitRolePreview()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-950 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-amber-900 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3 w-3" />
                  {exitingPreview ? 'Volviendo...' : 'Volver a Administrador'}
                </button>
              </div>
            </div>
          )}

          {!isDark && workspaceTabs && workspaceTabs.tabs.length > 0 && (
            <WorkspaceTabBar {...workspaceTabs} />
          )}
        </div>

        <main data-tour="main-content" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
