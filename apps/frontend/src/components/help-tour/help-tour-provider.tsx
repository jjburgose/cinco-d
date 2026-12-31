'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { filterResolvableSteps } from './dom-utils';
import { HelpTourOverlay } from './help-tour-overlay';
import { clearSeenTours, markTourAsSeen, readSeenTours } from './storage';
import type { HelpTourDefinition, HelpTourStep, HelpTourTheme } from './types';

interface StartTourOptions {
  scopeKey?: string;
  theme?: HelpTourTheme;
}

interface HelpTourContextValue {
  isOpen: boolean;
  activeTour: HelpTourDefinition | null;
  currentIndex: number;
  seenVersion: number;
  startTour: (tour: HelpTourDefinition, options?: StartTourOptions) => void;
  closeTour: (markSeen?: boolean) => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  isTourSeen: (scopeKey: string, tourId: string) => boolean;
  getSeenTours: (scopeKey: string) => string[];
  resetScopeProgress: (scopeKey: string) => void;
}

const HelpTourContext = createContext<HelpTourContextValue | null>(null);

export function HelpTourProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [activeTour, setActiveTour] = useState<HelpTourDefinition | null>(null);
  const [resolvedSteps, setResolvedSteps] = useState<HelpTourStep[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeScopeKey, setActiveScopeKey] = useState('default');
  const [activeTheme, setActiveTheme] = useState<HelpTourTheme>('brand');
  const [seenVersion, setSeenVersion] = useState(0);

  // Cerrar el tour suavemente si el usuario navega a otra ruta
  useEffect(() => {
    setActiveTour(null);
    setResolvedSteps([]);
    setCurrentIndex(0);
  }, [pathname]);

  const startTour = useCallback((tour: HelpTourDefinition, options?: StartTourOptions) => {
    const steps = filterResolvableSteps(tour.steps);
    if (steps.length === 0) return;

    const scope = options?.scopeKey?.trim() || 'default';
    setActiveScopeKey(scope);
    setActiveTheme(options?.theme ?? 'brand');
    setActiveTour(tour);
    setResolvedSteps(steps);
    setCurrentIndex(0);
  }, []);

  const closeTour = useCallback(
    (markSeen = true) => {
      if (markSeen && activeTour) {
        markTourAsSeen(activeScopeKey, activeTour.id);
        setSeenVersion((v) => v + 1);
      }
      setActiveTour(null);
      setResolvedSteps([]);
      setCurrentIndex(0);
    },
    [activeScopeKey, activeTour],
  );

  const nextStep = useCallback(() => {
    setCurrentIndex((prev) => {
      if (prev >= resolvedSteps.length - 1) return prev;
      return prev + 1;
    });
  }, [resolvedSteps.length]);

  const prevStep = useCallback(() => {
    setCurrentIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goToStep = useCallback(
    (index: number) => {
      if (index < 0 || index >= resolvedSteps.length) return;
      setCurrentIndex(index);
    },
    [resolvedSteps.length],
  );

  const getSeenTours = useCallback(
    (scopeKey: string) => {
      void seenVersion;
      return readSeenTours(scopeKey);
    },
    [seenVersion],
  );

  const isTourSeen = useCallback(
    (scopeKey: string, tourId: string) => {
      void seenVersion;
      return readSeenTours(scopeKey).includes(tourId);
    },
    [seenVersion],
  );

  const resetScopeProgress = useCallback((scopeKey: string) => {
    clearSeenTours(scopeKey);
    setSeenVersion((v) => v + 1);
  }, []);

  const value = useMemo<HelpTourContextValue>(
    () => ({
      isOpen: Boolean(activeTour && resolvedSteps.length > 0),
      activeTour,
      currentIndex,
      seenVersion,
      startTour,
      closeTour,
      nextStep,
      prevStep,
      goToStep,
      isTourSeen,
      getSeenTours,
      resetScopeProgress,
    }),
    [
      activeTour,
      resolvedSteps.length,
      currentIndex,
      seenVersion,
      startTour,
      closeTour,
      nextStep,
      prevStep,
      goToStep,
      isTourSeen,
      getSeenTours,
      resetScopeProgress,
    ],
  );

  return (
    <HelpTourContext.Provider value={value}>
      {children}
      {activeTour && resolvedSteps.length > 0 && (
        <HelpTourOverlay
          tour={activeTour}
          steps={resolvedSteps}
          currentIndex={currentIndex}
          theme={activeTheme}
          onNext={nextStep}
          onPrev={prevStep}
          onGoTo={goToStep}
          onClose={closeTour}
        />
      )}
    </HelpTourContext.Provider>
  );
}

export function useHelpTour(): HelpTourContextValue {
  const ctx = useContext(HelpTourContext);
  if (!ctx) {
    throw new Error('useHelpTour debe utilizarse dentro de HelpTourProvider');
  }
  return ctx;
}
