'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  PenTool,
  Save,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { AuthenticatedSignatureImage } from './signature-image';

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  color: string;
  width: number;
  points: Point[];
}

export interface SignatureCaptureModalProps {
  open: boolean;
  token: string;
  personName: string;
  initialTitle?: string | null;
  initialSubtitle?: string | null;
  existingFileId?: string | null;
  showMetadataFields?: boolean;
  modalTitle?: string;
  onClose: () => void;
  onSave: (payload: {
    file: File | null;
    signatureTitle?: string | null;
    signatureSubtitle?: string | null;
  }) => Promise<void>;
}

/**
 * Recorta márgenes transparentes y opcionalmente limpia fondo blanco/claro en un <canvas>.
 */
function processImageToTransparentPng(
  img: HTMLImageElement,
  removeWhiteBg: boolean,
  threshold: number,
): Promise<{ blob: Blob; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('No se pudo inicializar el lienzo de procesamiento de imagen.'));
      return;
    }

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        let a = data[idx + 3];

        if (removeWhiteBg && a > 0) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          if (lum >= threshold && chroma < 42) {
            a = 0;
            data[idx + 3] = 0;
          } else if (lum >= threshold - 28 && chroma < 42) {
            // Suavizado de bordes (anti-aliasing limpio)
            const ratio = Math.max(0, Math.min(1, (threshold - lum) / 28));
            a = Math.round(a * ratio);
            data[idx + 3] = a;
          }
        }

        if (a > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);

    // Auto-recorte ajustado con pequeño padding
    const outCanvas = document.createElement('canvas');
    if (maxX >= minX && maxY >= minY) {
      const pad = 10;
      const sx = Math.max(0, minX - pad);
      const sy = Math.max(0, minY - pad);
      const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
      const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);
      outCanvas.width = Math.max(1, sw);
      outCanvas.height = Math.max(1, sh);
      const outCtx = outCanvas.getContext('2d');
      if (outCtx) {
        outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      }
    } else {
      outCanvas.width = width;
      outCanvas.height = height;
      const outCtx = outCanvas.getContext('2d');
      if (outCtx) outCtx.drawImage(canvas, 0, 0);
    }

    outCanvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('No se pudo exportar la firma como PNG.'));
        return;
      }
      resolve({ blob, previewUrl: outCanvas.toDataURL('image/png') });
    }, 'image/png');
  });
}

function exportPadCanvasToPng(source: HTMLCanvasElement): Promise<{ blob: Blob; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const ctx = source.getContext('2d');
    if (!ctx) {
      reject(new Error('Lienzo de firma no disponible.'));
      return;
    }
    const { width, height } = source;
    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const a = data[(y * width + x) * 4 + 3];
        if (a > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      reject(new Error('Dibuja tu firma en el recuadro antes de guardar.'));
      return;
    }

    const pad = 14;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

    const out = document.createElement('canvas');
    out.width = Math.max(1, sw);
    out.height = Math.max(1, sh);
    const outCtx = out.getContext('2d');
    if (outCtx) {
      outCtx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    }

    out.toBlob((blob) => {
      if (!blob) {
        reject(new Error('No se pudo generar el archivo PNG de la firma.'));
        return;
      }
      resolve({ blob, previewUrl: out.toDataURL('image/png') });
    }, 'image/png');
  });
}

export function SignatureCaptureModal({
  open,
  token,
  personName,
  initialTitle,
  initialSubtitle,
  existingFileId,
  showMetadataFields = true,
  modalTitle = 'Configurar Firma Digital',
  onClose,
  onSave,
}: SignatureCaptureModalProps) {
  const toast = useToast();
  const [mode, setMode] = useState<'UPLOAD' | 'PAD'>('UPLOAD');
  const [signatureTitle, setSignatureTitle] = useState(initialTitle ?? '');
  const [signatureSubtitle, setSignatureSubtitle] = useState(initialSubtitle ?? '');
  const [saving, setSaving] = useState(false);

  // Estado modo UPLOAD
  const [rawImageEl, setRawImageEl] = useState<HTMLImageElement | null>(null);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [whiteThreshold, setWhiteThreshold] = useState(215);
  const [processedBlob, setProcessedBlob] = useState<Blob | null>(null);
  const [processedPreviewUrl, setProcessedPreviewUrl] = useState<string | null>(null);

  // Estado modo PAD
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const [inkColor, setInkColor] = useState('#0f172a');
  const [inkWidth, setInkWidth] = useState(2.6);
  const [padPreviewUrl, setPadPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSignatureTitle(initialTitle ?? '');
    setSignatureSubtitle(initialSubtitle ?? '');
    setRawImageEl(null);
    setProcessedBlob(null);
    setProcessedPreviewUrl(null);
    setStrokes([]);
    setPadPreviewUrl(null);
    setMode('UPLOAD');
  }, [open, initialTitle, initialSubtitle]);

  // Reprocesar imagen cuando cambie el toggle o umbral de fondo blanco
  useEffect(() => {
    if (!rawImageEl) return;
    let cancelled = false;
    processImageToTransparentPng(rawImageEl, removeWhiteBg, whiteThreshold)
      .then((res) => {
        if (cancelled) return;
        setProcessedBlob(res.blob);
        setProcessedPreviewUrl(res.previewUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setProcessedBlob(null);
          setProcessedPreviewUrl(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [rawImageEl, removeWhiteBg, whiteThreshold]);

  // Redibujar el pad cuando cambien los trazos
  const redrawPad = useCallback((list: Stroke[]) => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const s of list) {
      if (s.points.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      if (s.points.length === 1) {
        ctx.arc(s.points[0].x, s.points[0].y, s.width / 2, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
      } else {
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i += 1) {
          const prev = s.points[i - 1];
          const curr = s.points[i];
          const midX = (prev.x + curr.x) / 2;
          const midY = (prev.y + curr.y) / 2;
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
        }
        ctx.lineTo(s.points[s.points.length - 1].x, s.points[s.points.length - 1].y);
        ctx.stroke();
      }
    }
  }, []);

  useEffect(() => {
    if (mode !== 'PAD') return;
    redrawPad(strokes);
    if (strokes.length === 0) {
      setPadPreviewUrl(null);
    } else if (padCanvasRef.current) {
      setPadPreviewUrl(padCanvasRef.current.toDataURL('image/png'));
    }
  }, [mode, strokes, redrawPad]);

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>): Point {
    const canvas = padCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasCoords(e);
    const stroke: Stroke = { color: inkColor, width: inkWidth, points: [pt] };
    activeStrokeRef.current = stroke;
    setStrokes((prev) => [...prev, stroke]);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!activeStrokeRef.current) return;
    const pt = getCanvasCoords(e);
    activeStrokeRef.current.points.push(pt);
    redrawPad([...strokes.slice(0, -1), activeStrokeRef.current]);
  }

  function handlePointerUp() {
    if (!activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes((prev) => {
      const next = [...prev.slice(0, -1), { ...finished, points: [...finished.points] }];
      return next;
    });
  }

  function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.warning('Formato no soportado', 'Usa una imagen PNG, JPG o WEBP.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.warning('Archivo demasiado grande', 'El tamaño máximo de entrada es 4 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setRawImageEl(img);
      img.onerror = () => toast.error('No se pudo leer la imagen seleccionada');
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleConfirmSave() {
    setSaving(true);
    try {
      let fileToUpload: File | null = null;

      if (mode === 'UPLOAD' && processedBlob) {
        fileToUpload = new File([processedBlob], 'firma-digital.png', { type: 'image/png' });
      } else if (mode === 'PAD' && strokes.length > 0 && padCanvasRef.current) {
        const exported = await exportPadCanvasToPng(padCanvasRef.current);
        fileToUpload = new File([exported.blob], 'firma-trazo.png', { type: 'image/png' });
      }

      if (!fileToUpload && !existingFileId) {
        toast.warning(
          'Falta la imagen de firma',
          mode === 'UPLOAD'
            ? 'Selecciona una imagen de firma o cambia a la pestaña "Firmar en pantalla".'
            : 'Dibuja tu firma en el recuadro antes de guardar.',
        );
        setSaving(false);
        return;
      }

      await onSave({
        file: fileToUpload,
        signatureTitle: showMetadataFields ? signatureTitle.trim() || null : undefined,
        signatureSubtitle: showMetadataFields ? signatureSubtitle.trim() || null : undefined,
      });
      onClose();
    } catch (err) {
      toast.error('No se pudo guardar la firma', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const livePreviewSrc = mode === 'UPLOAD' ? processedPreviewUrl : padPreviewUrl;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <PenTool className="h-4 w-4 text-blue-700" />
              {modalTitle}
            </h2>
            <p className="text-xs text-slate-500">
              Titular: <strong className="text-slate-700">{personName}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Contenido scrollable */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Selector de método */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('UPLOAD')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${
                mode === 'UPLOAD'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Subir imagen (con limpieza de fondo)
            </button>
            <button
              type="button"
              onClick={() => setMode('PAD')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${
                mode === 'PAD'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              Firmar en pantalla (Pad táctil)
            </button>
          </div>

          {mode === 'UPLOAD' ? (
            <div className="space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition hover:border-blue-400 hover:bg-blue-50/30">
                <Upload className="h-6 w-6 text-blue-600" />
                <span className="mt-2 text-xs font-bold text-slate-800">
                  Haz clic o arrastra una imagen de firma (PNG, JPG o WEBP)
                </span>
                <span className="mt-0.5 text-[11px] text-slate-500">
                  Puedes subir una foto tomada sobre papel blanco: el sistema elimina el fondo y
                  recorta los bordes automáticamente.
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0])}
                />
              </label>

              {rawImageEl && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={removeWhiteBg}
                        onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                      Quitar fondo blanco y recortar bordes automáticamente
                    </label>
                    {removeWhiteBg && (
                      <div className="flex items-center gap-2 text-[11px] text-slate-600">
                        <span>Sensibilidad:</span>
                        <input
                          type="range"
                          min={160}
                          max={245}
                          value={whiteThreshold}
                          onChange={(e) => setWhiteThreshold(Number(e.target.value))}
                          className="w-28"
                        />
                        <span className="w-8 font-mono font-semibold">{whiteThreshold}</span>
                      </div>
                    )}
                  </div>

                  {processedPreviewUrl && (
                    <div
                      className="mt-3 flex h-28 items-center justify-center rounded-lg border border-slate-200 p-2"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)',
                        backgroundSize: '14px 14px',
                        backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={processedPreviewUrl}
                        alt="Vista previa firma procesada"
                        className="max-h-24 max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-600">Tinta:</span>
                  {[
                    { hex: '#0f172a', label: 'Negro' },
                    { hex: '#1e3a8a', label: 'Azul' },
                  ].map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setInkColor(c.hex)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        inkColor === c.hex
                          ? 'border-blue-600 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: c.hex }}
                      />
                      {c.label}
                    </button>
                  ))}
                  <span className="ml-2 font-semibold text-slate-600">Trazo:</span>
                  <input
                    type="range"
                    min={1.4}
                    max={4.5}
                    step={0.2}
                    value={inkWidth}
                    onChange={(e) => setInkWidth(Number(e.target.value))}
                    className="w-20"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Undo2 className="h-3 w-3" />
                    Deshacer
                  </button>
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes([])}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                  >
                    <Eraser className="h-3 w-3" />
                    Limpiar
                  </button>
                </div>
              </div>

              <div className="relative overflow-hidden rounded-xl border-2 border-slate-300 bg-white">
                <canvas
                  ref={padCanvasRef}
                  width={680}
                  height={210}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="h-44 w-full cursor-crosshair touch-none"
                />
                {strokes.length === 0 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                    Firma aquí con mouse, pantalla táctil o lápiz óptico
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Metadatos del bloque de firma */}
          {showMetadataFields && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField
                label="Cargo o título al firmar"
                hint="Ej. Rectora, Coordinador Académico, Director de Grupo, Orientadora Escolar"
              >
                <input
                  value={signatureTitle}
                  onChange={(e) => setSignatureTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Cargo mostrado debajo de la firma"
                  className={fieldInputClass(false)}
                />
              </FormField>
              <FormField
                label="Subtítulo opcional (Cédula / Tarjeta Profesional)"
                hint="Ej. C.C. 1.020.304.506 o T.P. 98765"
              >
                <input
                  value={signatureSubtitle}
                  onChange={(e) => setSignatureSubtitle(e.target.value)}
                  maxLength={120}
                  placeholder="Opcional"
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>
          )}

          {/* Vista previa real del bloque de firma en PDF */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Vista previa en documentos PDF
            </p>
            <div className="mx-auto mt-3 flex max-w-xs flex-col items-center rounded-lg border border-slate-200 bg-white px-6 py-4 text-center shadow-2xs">
              <div className="flex h-14 items-end justify-center">
                {livePreviewSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={livePreviewSrc}
                    alt="Firma nueva"
                    className="max-h-14 max-w-[190px] object-contain"
                  />
                ) : existingFileId ? (
                  <AuthenticatedSignatureImage
                    fileId={existingFileId}
                    token={token}
                    alt={`Firma actual de ${personName}`}
                    className="max-h-14 max-w-[190px] object-contain"
                  />
                ) : (
                  <span className="pb-2 text-[11px] italic text-slate-400">
                    (Espacio para firma digital)
                  </span>
                )}
              </div>
              <div className="mt-1 h-px w-full bg-slate-800" />
              <p className="mt-1.5 text-xs font-extrabold text-slate-900">{personName}</p>
              <p className="text-[11px] font-medium text-slate-600">
                {signatureTitle.trim() || 'Cargo institucional'}
              </p>
              {signatureSubtitle.trim() && (
                <p className="text-[10px] text-slate-500">{signatureSubtitle.trim()}</p>
              )}
            </div>
          </div>
        </div>

        {/* Pie del modal */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleConfirmSave()}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Guardando...' : 'Guardar Firma'}
          </button>
        </div>
      </div>
    </div>
  );
}
