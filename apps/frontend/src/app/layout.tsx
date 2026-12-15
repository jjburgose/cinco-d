import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/shared/providers';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: 'CINCO D (5D) — Plataforma Escolar Multi-Tenant',
  description:
    'Gestión académica, convivencia escolar y administración institucional con motor evaluativo 5D parametrizable.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
