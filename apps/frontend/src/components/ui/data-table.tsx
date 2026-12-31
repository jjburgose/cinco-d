'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileSpreadsheet,
  Printer,
  Search,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useToast } from '@/components/ui/toast-provider';
import { SearchableSelect } from './searchable-select';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  headerRender?: (ctx: { paginatedRows: T[]; filteredRows: T[] }) => ReactNode;
  render: (row: T) => ReactNode;
  exportValue?: (row: T) => string | number | boolean | null | undefined;
  searchValue?: (row: T) => string;
  excludeFromExport?: boolean;
  className?: string;
}

interface DataTableProps<T> {
  title: string;
  exportFilename: string;
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  getRowClassName?: (row: T) => string;
  topBanner?: ReactNode | ((ctx: { paginatedRows: T[]; filteredRows: T[] }) => ReactNode);
  defaultPageSize?: number;
  pageSizeOptions?: number[];
  searchPlaceholder?: string;
  emptyMessage?: string;
  schoolName?: string;
  dark?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function DataTable<T>({
  title,
  exportFilename,
  data,
  columns,
  getRowKey,
  getRowClassName,
  topBanner,
  defaultPageSize = 10,
  pageSizeOptions = [5, 10, 20, 50, 100],
  searchPlaceholder = 'Buscar en la tabla...',
  emptyMessage = 'No se encontraron registros.',
  schoolName = 'CINCO D (5D)',
  dark = false,
}: DataTableProps<T>) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const exportableColumns = useMemo(
    () => columns.filter((col) => !col.excludeFromExport),
    [columns],
  );

  const filteredData = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data;
    return data.filter((row) =>
      columns.some((col) => {
        const text = col.searchValue
          ? col.searchValue(row)
          : col.exportValue
            ? String(col.exportValue(row) ?? '')
            : '';
        return text.toLowerCase().includes(q);
      }),
    );
  }, [data, columns, query]);

  const totalItems = filteredData.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredData.slice(start, start + pageSize);
  }, [filteredData, safePage, pageSize]);

  const rangeStart = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, totalItems);

  function handleExportExcel() {
    if (filteredData.length === 0) {
      toast.warning('Sin datos para exportar', 'No hay registros que coincidan con el filtro actual.');
      return;
    }

    const rowsForSheet = filteredData.map((row) => {
      const record: Record<string, string | number | boolean> = {};
      for (const col of exportableColumns) {
        const val = col.exportValue ? col.exportValue(row) : '';
        record[col.header] = val === null || val === undefined ? '' : val;
      }
      return record;
    });

    const worksheet = XLSX.utils.json_to_sheet(rowsForSheet);
    worksheet['!cols'] = exportableColumns.map((col) => {
      const maxLen = Math.max(
        col.header.length,
        ...rowsForSheet.map((r) => String(r[col.header] ?? '').length),
      );
      return { wch: Math.min(48, Math.max(12, maxLen + 2)) };
    });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, title.slice(0, 31) || 'Datos');
    const dateStamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `${exportFilename}_${dateStamp}.xlsx`);

    toast.success(
      'Exportado a Excel (.xlsx)',
      `${filteredData.length} registro(s) descargados en ${exportFilename}_${dateStamp}.xlsx`,
    );
  }

  function handlePrint() {
    if (filteredData.length === 0) {
      toast.warning('Sin datos para imprimir', 'No hay registros visibles para imprimir.');
      return;
    }

    const headersHtml = exportableColumns
      .map((col) => `<th>${escapeHtml(col.header)}</th>`)
      .join('');
    const bodyHtml = filteredData
      .map(
        (row) =>
          `<tr>${exportableColumns
            .map((col) => {
              const raw = col.exportValue ? String(col.exportValue(row) ?? '') : '';
              return `<td>${escapeHtml(raw)}</td>`;
            })
            .join('')}</tr>`,
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — ${escapeHtml(schoolName)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 24px; }
    h1 { font-size: 18px; margin: 0 0 4px 0; }
    .meta { font-size: 11px; color: #475569; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: bold; }
    tr:nth-child(even) td { background: #f8fafc; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(schoolName)} — ${escapeHtml(title)}</h1>
  <div class="meta">Generado: ${escapeHtml(new Date().toLocaleString())} · Total registros: ${filteredData.length}${query.trim() ? ` · Filtro: "${escapeHtml(query.trim())}"` : ''}</div>
  <table>
    <thead><tr>${headersHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body>
</html>`;

    // Usar iframe oculto para imprimir sin bloqueos de popups
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc && iframe.contentWindow) {
      doc.open();
      doc.write(html);
      doc.close();
      iframe.contentWindow.focus();
      setTimeout(() => {
        iframe.contentWindow?.print();
        setTimeout(() => {
          document.body.removeChild(iframe);
        }, 1000);
      }, 150);
    } else {
      document.body.removeChild(iframe);
      toast.error('No se pudo abrir la vista de impresión');
    }
  }

  return (
    <div
      data-tour="datatable-container"
      className={`overflow-hidden rounded-2xl border shadow-sm ${
        dark ? 'border-slate-800 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900'
      }`}
    >
      {/* Barra superior de búsqueda + acciones Imprimir / Excel */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${
          dark ? 'border-slate-800 bg-slate-900/80' : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <div data-tour="datatable-search" className="relative min-w-[220px] flex-1 max-w-md">
          <Search
            className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${
              dark ? 'text-slate-500' : 'text-slate-400'
            }`}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className={`w-full rounded-lg border py-1.5 pl-9 pr-8 text-xs transition focus:outline-none focus:ring-2 ${
              dark
                ? 'border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-blue-500/30'
                : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-blue-600/20'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setPage(1);
              }}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div data-tour="datatable-actions" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              dark
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Exportar Excel
          </button>
        </div>
      </div>

      {/* Banner contextual opcional (ej. acciones masivas sobre filas seleccionadas) */}
      {typeof topBanner === 'function'
        ? topBanner({ paginatedRows, filteredRows: filteredData })
        : topBanner}

      {/* Tabla */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead
            className={`border-b ${
              dark
                ? 'border-slate-800 bg-slate-950/60 text-slate-400'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            <tr>
              {columns.map((col) => (
                <th key={col.key} className={`px-4 py-3 font-semibold ${col.className ?? ''}`}>
                  {col.headerRender
                    ? col.headerRender({ paginatedRows, filteredRows: filteredData })
                    : col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={`divide-y ${dark ? 'divide-slate-800' : 'divide-slate-100'}`}>
            {paginatedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className={`px-4 py-8 text-center text-xs ${
                    dark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginatedRows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={`${dark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50/80'} ${
                    getRowClassName ? getRowClassName(row) : ''
                  }`}
                >
                  {columns.map((col) => (
                    <td key={col.key} className={`px-4 py-3 align-middle ${col.className ?? ''}`}>
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pie de paginación */}
      <div
        data-tour="datatable-pagination"
        className={`flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs ${
          dark
            ? 'border-slate-800 bg-slate-900/80 text-slate-400'
            : 'border-slate-200 bg-slate-50/70 text-slate-600'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Mostrando <strong>{rangeStart}</strong>–<strong>{rangeEnd}</strong> de{' '}
            <strong>{totalItems}</strong>
          </span>
          <label className="inline-flex items-center gap-1.5">
            <span>Filas:</span>
            <SearchableSelect
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className={`rounded-md border px-2 py-1 text-xs ${
                dark
                  ? 'border-slate-700 bg-slate-950 text-white'
                  : 'border-slate-300 bg-white text-slate-900'
              }`}
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </SearchableSelect>
          </label>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage(1)}
            aria-label="Primera página"
            className={`rounded-md border p-1.5 disabled:opacity-35 ${
              dark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100'
            }`}
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Página anterior"
            className={`rounded-md border p-1.5 disabled:opacity-35 ${
              dark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100'
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="px-2.5 font-semibold">
            Página {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Página siguiente"
            className={`rounded-md border p-1.5 disabled:opacity-35 ${
              dark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100'
            }`}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage(totalPages)}
            aria-label="Última página"
            className={`rounded-md border p-1.5 disabled:opacity-35 ${
              dark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100'
            }`}
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
