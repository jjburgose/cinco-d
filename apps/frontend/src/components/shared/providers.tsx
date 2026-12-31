'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { SessionExpiryMonitor } from '@/components/auth/session-expiry-monitor';
import { BrandProvider } from '@/components/branding/brand-provider';
import { HelpTourProvider } from '@/components/help-tour';
import { ToastProvider } from '@/components/ui/toast-provider';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrandProvider>
          <HelpTourProvider>
            <SessionExpiryMonitor />
            {children}
          </HelpTourProvider>
        </BrandProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
