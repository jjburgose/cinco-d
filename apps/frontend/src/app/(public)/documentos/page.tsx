'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Download, FileText, Filter } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { PUBLIC_DOCS_TOUR } from '@/components/help-tour/tours/public-tours';
import { PublicShell } from '@/components/landing/public-shell';
import { PublicPagination } from '@/components/ui/public-pagination';
import { apiFetch } from '@/lib/api';

interface PublicDocItem {
  id: string;
  category: string;
  title: string;
  description?: string | null;
  versionCode?: string | null;
  validYear?: number | null;
  downloadUrl: string;
}

interface PaginatedDocsResponse {
  items: PublicDocItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  availableCategories: string[];
}

export default function InstitutionalDocsPage() {
  const { bootstrap, isLoading } = useBrand();
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedDocsResponse | null>(null);

  const docsModule = bootstrap?.landingModules.find((m) => m.moduleKey === 'INSTITUTIONAL_DOCS');
  const pageSize = Math.max(
    1,
    Math.min(
      50,
      Number((docsModule?.configJson as { pageSize?: number } | undefined)?.pageSize) || 6,
    ),
  );

  useEffect(() => {
    if (!bootstrap) return;
    let active = true;
    const catParam = categoryFilter !== 'ALL' ? `&category=${encodeURIComponent(categoryFilter)}` : '';
    apiFetch<PaginatedDocsResponse>(
      `/api/public/documents?page=${page}&limit=${pageSize}${catParam}`,
    )
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bootstrap, page, pageSize, categoryFilter]);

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
  const categories = data ? data.availableCategories : [];

  return (
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: PUBLIC_DOCS_TOUR,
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
            <FileText className="h-7 w-7" />
            {docsModule?.title || 'Documentos y Transparencia'}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/90">
            {docsModule?.subtitle ||
              'Consulta y descarga el Proyecto Educativo Institucional (PEI), Manual de Convivencia, SIEE (Decreto 1290) y resoluciones vigentes.'}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-12">
        {categories.length > 0 && (
          <div data-tour="public-docs-filters" className="mb-6 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Filter className="h-3.5 w-3.5" />
              Categoría:
            </span>
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('ALL');
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                categoryFilter === 'ALL'
                  ? 'text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              style={categoryFilter === 'ALL' ? { backgroundColor: 'var(--brand-primary)' } : undefined}
            >
              Todos
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  categoryFilter === cat
                    ? 'text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
                style={categoryFilter === cat ? { backgroundColor: 'var(--brand-primary)' } : undefined}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {items.length === 0 ? (
          <div
            data-tour="public-docs-list"
            className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500"
          >
            Aún no hay documentos institucionales publicados. El administrador puede subir PEI, Manual de Convivencia y SIEE desde el panel.
          </div>
        ) : (
          <>
            <div data-tour="public-docs-list" className="grid gap-4 md:grid-cols-2">
              {items.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span
                        className="rounded px-2 py-0.5 text-white"
                        style={{ backgroundColor: 'var(--brand-secondary)' }}
                      >
                        {doc.category}
                      </span>
                      {doc.validYear && <span className="text-slate-500">Vigencia {doc.validYear}</span>}
                      {doc.versionCode && <span className="text-slate-400">v{doc.versionCode}</span>}
                    </div>
                    <h2 className="mt-2 text-base font-bold text-slate-900">{doc.title}</h2>
                    {doc.description && (
                      <p className="mt-1 text-xs text-slate-600">{doc.description}</p>
                    )}
                  </div>

                  <a
                    href={doc.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    <Download className="h-4 w-4" />
                    Descargar
                  </a>
                </div>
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
