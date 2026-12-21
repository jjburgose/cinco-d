'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiDownloadBlob } from '@/lib/api';

export interface PdfPreviewTarget {
  id: string;
  title: string;
  filename: string;
  verificationCode: string;
  sha256Checksum: string;
  downloadUrl: string;
  previewUrl: string;
  sizeBytes?: number;
}

interface PdfPreviewModalProps {
  target: PdfPreviewTarget | null;
  token: string;
  onClose: () => void;
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function PdfPreviewModal({ target, token, onClose }: PdfPreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [cachedBlob, setCachedBlob] = useState<Blob | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) {
      setBlobUrl(null);
      setCachedBlob(null);
      setError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);

    apiDownloadBlob(target.previewUrl, { token })
      .then(({ blob }) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setCachedBlob(blob);
        setBlobUrl(createdUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar el documento PDF.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [target, token]);

  if (!target) return null;

  async function handleDownload() {
    if (!target) return;
    if (cachedBlob) {
      triggerBlobDownload(cachedBlob, target.filename);
      return;
    }
    const { blob, filename } = await apiDownloadBlob(target.downloadUrl, { token });
    triggerBlobDownload(blob, filename || target.filename);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-modal-title"
    >
      <div className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl">
        {/* Barra superior */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 px-5 py-3.5 text-white">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
              <FileText className="h-4 w-4 text-blue-300" />
            </div>
            <div className="min-w-0">
              <h2 id="pdf-preview-modal-title" className="truncate text-sm font-bold">
                {target.title}
              </h2>
              <p className="truncate font-mono text-[11px] text-slate-300">
                QR: {target.verificationCode} · SHA-256: {target.sha256Checksum.slice(0, 16)}…
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/verificar/${encodeURIComponent(target.verificationCode)}`}
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <QrCode className="h-3.5 w-3.5" />
              Verificar QR
              <ExternalLink className="h-3 w-3 opacity-80" />
            </Link>
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Download className="h-3.5 w-3.5" />
              Descargar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar visor PDF"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 transition hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Franja de integridad */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-[11px] text-emerald-950">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              PDF oficial almacenado con huella SHA-256 verificada en <code>doc_archivos</code> y
              registrado en <code>doc_emitidos</code>.
            </span>
          </div>
          {target.sizeBytes ? (
            <span className="inline-flex items-center gap-1 font-mono text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {(target.sizeBytes / 1024).toFixed(1)} KB
            </span>
          ) : null}
        </div>

        {/* Visor binario real */}
        <div className="relative min-h-0 flex-1 bg-slate-200">
          {loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-600">
              <Loader2 className="h-8 w-8 animate-spin text-blue-700" />
              <p className="text-xs font-semibold">Cargando documento PDF verificado...</p>
            </div>
          ) : error ? (
            <div className="flex h-full items-center justify-center p-6">
              <div className="max-w-md rounded-xl border border-red-200 bg-white p-5 text-center shadow-sm">
                <p className="text-sm font-bold text-red-700">No se pudo visualizar el PDF</p>
                <p className="mt-1 text-xs text-slate-600">{error}</p>
              </div>
            </div>
          ) : blobUrl ? (
            <iframe
              src={blobUrl}
              title={target.title}
              className="h-full w-full border-0 bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
