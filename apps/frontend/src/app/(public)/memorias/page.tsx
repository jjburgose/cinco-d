'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, Filter, History } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { PUBLIC_MEMORIES_TOUR } from '@/components/help-tour/tours/public-tours';
import { PublicShell } from '@/components/landing/public-shell';
import { PublicPagination } from '@/components/ui/public-pagination';
import { apiFetch } from '@/lib/api';

interface MemoryRecord {
  id: string;
  year: number;
  category: string;
  promotionLabel?: string | null;
  title: string;
  description?: string | null;
}

interface PaginatedMemoriesResponse {
  items: MemoryRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  availableYears: number[];
}

export default function MemoriesPage() {
  const { bootstrap, isLoading } = useBrand();
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedMemoriesResponse | null>(null);

  const memoriesModule = bootstrap?.landingModules.find((m) => m.moduleKey === 'MEMORIES');
  const pageSize = Math.max(
    1,
    Math.min(
      50,
      Number((memoriesModule?.configJson as { pageSize?: number } | undefined)?.pageSize) || 6,
    ),
  );

  useEffect(() => {
    if (!bootstrap) return;
    let active = true;
    const yearParam = yearFilter !== 'ALL' ? `&year=${encodeURIComponent(yearFilter)}` : '';
    apiFetch<PaginatedMemoriesResponse>(
      `/api/public/memories?page=${page}&limit=${pageSize}${yearParam}`,
    )
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bootstrap, page, pageSize, yearFilter]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  const items = data ? data.items : [];
  const total = data ? data.total : 0;
  const totalPages = data ? data.totalPages : 1;
  const years = data ? data.availableYears.map(String) : [];

  return (
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: PUBLIC_MEMORIES_TOUR,
        theme: 'brand',
      }}
    >
      <section
        className="py-12 text-white"
        style={{
          background: `linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-secondary) 100%)`,
        }}
      >
        <div className="mx-auto max-w-6xl px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-white/80 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al inicio
          </Link>
          <h1 className="mt-3 flex items-center gap-2.5 text-3xl font-extrabold">
            <History className="h-7 w-7" />
            {memoriesModule?.title || 'Memorias Institucionales'}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/90">
            Archivo histórico de promociones de egresados, actos cívicos, culturales, científicos y deportivos.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-12">
        {years.length > 0 && (
          <div data-tour="public-memories-filters" className="mb-6 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Filter className="h-3.5 w-3.5" />
              Filtrar por año:
            </span>
            <button
              type="button"
              onClick={() => {
                setYearFilter('ALL');
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                yearFilter === 'ALL'
                  ? 'text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              style={yearFilter === 'ALL' ? { backgroundColor: 'var(--brand-primary)' } : undefined}
            >
              Todos
            </button>
            {years.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  setYearFilter(yr);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  yearFilter === yr
                    ? 'text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
                style={yearFilter === yr ? { backgroundColor: 'var(--brand-primary)' } : undefined}
              >
                {yr}
              </button>
            ))}
          </div>
        )}

        {items.length === 0 ? (
          <div
            data-tour="public-memories-list"
            className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500"
          >
            Aún no hay memorias históricas registradas. El administrador puede agregarlas desde el panel.
          </div>
        ) : (
          <>
            <div data-tour="public-memories-list" className="grid gap-6 md:grid-cols-3">
              {items.map((mem) => (
                <article
                  key={mem.id}
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                    <span
                      className="rounded px-2 py-0.5 text-white"
                      style={{ backgroundColor: 'var(--brand-secondary)' }}
                    >
                      {mem.category}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {mem.year}
                    </span>
                  </div>
                  <h2 className="mt-3 text-base font-bold text-slate-900">{mem.title}</h2>
                  {mem.promotionLabel && (
                    <p className="mt-1 text-xs font-semibold" style={{ color: 'var(--brand-primary)' }}>
                      {mem.promotionLabel}
                    </p>
                  )}
                  {mem.description && (
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{mem.description}</p>
                  )}
                </article>
              ))}
            </div>

            <PublicPagination
              page={page}
              totalPages={totalPages}
              totalItems={total}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </>
        )}
      </section>
    </PublicShell>
  );
}
