'use client';

import type { ReactNode } from 'react';
import { useBrand } from '@/components/branding/brand-provider';
import { HelpTourButton, type HelpTourMenuConfig } from '@/components/help-tour';

export type LoginCardPosition = 'LEFT' | 'CENTER' | 'RIGHT';

export interface LoginAppearanceConfig {
  overlay: number;
  position: LoginCardPosition;
  title: string;
  subtitle: string;
}

export const DEFAULT_LOGIN_BG_OVERLAY = 45;
export const DEFAULT_LOGIN_CARD_POSITION: LoginCardPosition = 'CENTER';

export function resolveLoginBackgroundOverlay(
  tokens?: Record<string, unknown> | null,
): number {
  const raw = tokens?.loginBackgroundOverlay;
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_LOGIN_BG_OVERLAY;
  return Math.max(0, Math.min(80, Math.round(parsed)));
}

export function resolveLoginAppearance(
  tokens?: Record<string, unknown> | null,
): LoginAppearanceConfig {
  const rawPos = String(tokens?.loginCardPosition ?? '').toUpperCase();
  const position: LoginCardPosition =
    rawPos === 'LEFT' || rawPos === 'RIGHT' || rawPos === 'CENTER'
      ? rawPos
      : DEFAULT_LOGIN_CARD_POSITION;

  const title =
    typeof tokens?.loginBackgroundTitle === 'string'
      ? tokens.loginBackgroundTitle.trim()
      : '';
  const subtitle =
    typeof tokens?.loginBackgroundSubtitle === 'string'
      ? tokens.loginBackgroundSubtitle.trim()
      : '';

  return {
    overlay: resolveLoginBackgroundOverlay(tokens),
    position,
    title,
    subtitle,
  };
}

interface AuthBackgroundShellProps {
  children: ReactNode;
  variant?: 'light' | 'dark';
  helpTour?: HelpTourMenuConfig;
}

export function AuthBackgroundShell({
  children,
  variant = 'light',
  helpTour,
}: AuthBackgroundShellProps) {
  const { bootstrap } = useBrand();
  const bgUrl = bootstrap?.schoolConfig?.loginBackgroundUrl ?? null;
  const appearance = resolveLoginAppearance(
    bootstrap?.schoolConfig?.customCssTokensJson,
  );
  const effectiveOverlay =
    variant === 'dark' ? Math.max(55, appearance.overlay) : appearance.overlay;
  const hasText = Boolean(appearance.title || appearance.subtitle);
  const isLightText = Boolean(bgUrl) || variant === 'dark';

  return (
    <main
      className={`relative flex min-h-screen w-full flex-col justify-center px-4 py-10 sm:px-6 lg:px-12 ${
        bgUrl
          ? variant === 'dark'
            ? 'text-white'
            : 'text-slate-900'
          : variant === 'dark'
            ? 'bg-slate-950 text-white'
            : 'bg-slate-50 text-slate-900'
      }`}
    >
      {bgUrl && (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
            style={{ backgroundImage: `url("${bgUrl}")` }}
          />
          <div
            aria-hidden="true"
            className="fixed inset-0 z-0"
            style={{ backgroundColor: `rgba(15, 23, 42, ${effectiveOverlay / 100})` }}
          />
        </>
      )}

      {helpTour && (
        <div className="fixed right-4 top-4 z-20 sm:right-6 sm:top-6">
          <HelpTourButton
            config={helpTour}
            variant="floating-auth"
            authOnDarkBackdrop={isLightText}
          />
        </div>
      )}

      {appearance.position === 'CENTER' ? (
        <>
          <div data-tour="auth-card" className="relative z-10 mx-auto w-full max-w-md">
            {children}
          </div>

          {hasText && (
            <div
              className={`relative z-10 mx-auto mt-6 w-full max-w-md text-center lg:fixed lg:bottom-8 lg:right-8 lg:mx-0 lg:mt-0 lg:max-w-md lg:text-right ${
                isLightText ? 'text-white' : 'text-slate-800'
              }`}
            >
              <div
                className="mx-auto mb-2.5 h-1 w-12 rounded-full lg:ml-auto lg:mr-0"
                style={{ backgroundColor: 'var(--brand-accent)' }}
              />
              {appearance.title && (
                <h2
                  className={`text-lg font-extrabold leading-snug sm:text-2xl ${
                    isLightText ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]' : ''
                  }`}
                >
                  {appearance.title}
                </h2>
              )}
              {appearance.subtitle && (
                <p
                  className={`mt-1.5 text-xs leading-relaxed sm:text-sm ${
                    isLightText
                      ? 'text-white/90 drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]'
                      : 'text-slate-600'
                  }`}
                >
                  {appearance.subtitle}
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <div
          className={`relative z-10 mx-auto flex w-full max-w-6xl flex-col items-center gap-8 lg:flex-row lg:items-center lg:gap-12 ${
            appearance.position === 'LEFT' ? 'lg:justify-start' : 'lg:justify-end'
          }`}
        >
          {/* Bloque de texto sobre la imagen (a la izquierda cuando el login está a la derecha) */}
          {appearance.position === 'RIGHT' && hasText && (
            <div
              className={`order-2 flex flex-1 flex-col items-center justify-center px-2 text-center lg:order-1 lg:px-8 ${
                isLightText ? 'text-white' : 'text-slate-800'
              }`}
            >
              <div
                className="mb-3 h-1 w-14 rounded-full"
                style={{ backgroundColor: 'var(--brand-accent)' }}
              />
              {appearance.title && (
                <h2
                  className={`max-w-xl text-2xl font-extrabold leading-tight sm:text-4xl ${
                    isLightText ? 'drop-shadow-[0_3px_14px_rgba(0,0,0,0.65)]' : ''
                  }`}
                >
                  {appearance.title}
                </h2>
              )}
              {appearance.subtitle && (
                <p
                  className={`mt-3 max-w-lg text-sm leading-relaxed sm:text-base ${
                    isLightText
                      ? 'text-white/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]'
                      : 'text-slate-600'
                  }`}
                >
                  {appearance.subtitle}
                </p>
              )}
            </div>
          )}

          {/* Tarjeta del formulario de login */}
          <div
            data-tour="auth-card"
            className={`w-full max-w-md shrink-0 ${
              appearance.position === 'RIGHT' ? 'order-1 lg:order-2' : 'order-1'
            }`}
          >
            {children}
          </div>

          {/* Bloque de texto sobre la imagen (a la derecha cuando el login está a la izquierda) */}
          {appearance.position === 'LEFT' && hasText && (
            <div
              className={`order-2 flex flex-1 flex-col items-center justify-center px-2 text-center lg:px-8 ${
                isLightText ? 'text-white' : 'text-slate-800'
              }`}
            >
              <div
                className="mb-3 h-1 w-14 rounded-full"
                style={{ backgroundColor: 'var(--brand-accent)' }}
              />
              {appearance.title && (
                <h2
                  className={`max-w-xl text-2xl font-extrabold leading-tight sm:text-4xl ${
                    isLightText ? 'drop-shadow-[0_3px_14px_rgba(0,0,0,0.65)]' : ''
                  }`}
                >
                  {appearance.title}
                </h2>
              )}
              {appearance.subtitle && (
                <p
                  className={`mt-3 max-w-lg text-sm leading-relaxed sm:text-base ${
                    isLightText
                      ? 'text-white/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]'
                      : 'text-slate-600'
                  }`}
                >
                  {appearance.subtitle}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
