'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Plus,
  Sparkles,
  ToggleLeft,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  QUESTION_DIFFICULTIES,
  QUESTION_DIFFICULTY_LABELS,
  QUESTION_TYPE_CATALOG,
  type QuestionDifficultyCode,
  type QuestionTypeCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';

export interface QuestionEditorValue {
  questionType: QuestionTypeCode;
  difficulty: QuestionDifficultyCode;
  promptText: string;
  imageFileId: string | null;
  points: number;
  explanationText: string;
  saveToBank: boolean;
  bankScope: 'PERSONAL' | 'INSTITUTIONAL';
  configJson: {
    options?: Array<{ id: string; text: string; isCorrect: boolean }>;
    correctBoolean?: boolean;
    acceptedAnswers?: string[];
    caseSensitive?: boolean;
    ignoreAccents?: boolean;
    pairs?: Array<{ id: string; leftText: string; rightText: string }>;
    templateText?: string;
    rubricHint?: string;
    maxWords?: number | null;
  };
}

export function buildDefaultQuestionValue(
  questionType: QuestionTypeCode = 'MULTIPLE_CHOICE_SINGLE',
): QuestionEditorValue {
  return {
    questionType,
    difficulty: 'BASIC',
    promptText: '',
    imageFileId: null,
    points: 10,
    explanationText: '',
    saveToBank: true,
    bankScope: 'PERSONAL',
    configJson:
      questionType === 'MULTIPLE_CHOICE_SINGLE' || questionType === 'MULTIPLE_CHOICE_MULTI'
        ? {
            options: [
              { id: 'opt_a', text: '', isCorrect: true },
              { id: 'opt_b', text: '', isCorrect: false },
              { id: 'opt_c', text: '', isCorrect: false },
              { id: 'opt_d', text: '', isCorrect: false },
            ],
          }
        : questionType === 'TRUE_FALSE'
          ? { correctBoolean: true }
          : questionType === 'SHORT_ANSWER'
            ? { acceptedAnswers: [''], ignoreAccents: true, caseSensitive: false }
            : questionType === 'MATCHING'
              ? {
                  pairs: [
                    { id: 'pair_1', leftText: '', rightText: '' },
                    { id: 'pair_2', leftText: '', rightText: '' },
                    { id: 'pair_3', leftText: '', rightText: '' },
                  ],
                }
              : questionType === 'FILL_BLANKS'
                ? { templateText: '', ignoreAccents: true, caseSensitive: false }
                : { rubricHint: '', maxWords: 300 },
  };
}

interface QuestionEditorFormProps {
  token: string;
  value: QuestionEditorValue;
  onChange: (next: QuestionEditorValue) => void;
  showBankSaveToggle?: boolean;
  showPointsField?: boolean;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function QuestionEditorForm({
  token,
  value,
  onChange,
  showBankSaveToggle = true,
  showPointsField = true,
}: QuestionEditorFormProps) {
  const toast = useToast();
  const [uploadingImage, setUploadingImage] = useState(false);

  const selectedMeta =
    QUESTION_TYPE_CATALOG.find((t) => t.code === value.questionType) ?? QUESTION_TYPE_CATALOG[0];

  function handleSelectType(nextType: QuestionTypeCode) {
    const fresh = buildDefaultQuestionValue(nextType);
    onChange({
      ...value,
      questionType: nextType,
      configJson: fresh.configJson,
    });
  }

  async function handleImageUpload(file: File) {
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/question-bank/upload-image', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || 'Error subiendo imagen');
      onChange({ ...value, imageFileId: json.data.fileId });
      toast.success('Imagen adjuntada a la pregunta');
    } catch (err) {
      toast.error('No se pudo subir la imagen', err instanceof Error ? err.message : '');
    } finally {
      setUploadingImage(false);
    }
  }

  const detectedBlanks =
    value.questionType === 'FILL_BLANKS'
      ? Array.from((value.configJson.templateText || '').matchAll(/\[([^\[\]]+)\]/g)).map(
          (m) => m[1],
        )
      : [];

  return (
    <div className="space-y-5">
      {/* Selector visual amigable de tipo de pregunta (sin tecnicismos) */}
      <div className="space-y-2">
        <p className="text-xs font-bold text-slate-800">
          1. Elige el tipo de pregunta (haz clic en la tarjeta):
        </p>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {QUESTION_TYPE_CATALOG.map((qt) => {
            const active = value.questionType === qt.code;
            const Icon =
              qt.code === 'MULTIPLE_CHOICE_SINGLE'
                ? CheckCircle2
                : qt.code === 'MULTIPLE_CHOICE_MULTI'
                  ? ListChecks
                  : qt.code === 'TRUE_FALSE'
                    ? ToggleLeft
                    : qt.code === 'SHORT_ANSWER'
                      ? Type
                      : qt.code === 'MATCHING'
                        ? Layers
                        : qt.code === 'FILL_BLANKS'
                          ? Sparkles
                          : FileText;
            return (
              <button
                key={qt.code}
                type="button"
                onClick={() => handleSelectType(qt.code)}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-blue-600 bg-blue-50/80 ring-2 ring-blue-500/30'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <Icon className={`h-4 w-4 ${active ? 'text-blue-700' : 'text-slate-500'}`} />
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                      qt.isAutoGradable
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {qt.isAutoGradable ? 'Auto' : 'Manual'}
                  </span>
                </div>
                <span className="mt-1.5 text-xs font-bold text-slate-900">{qt.shortLabel}</span>
                <span className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-500">
                  {qt.description}
                </span>
              </button>
            );
          })}
        </div>
        <p className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span>{selectedMeta.exampleHint}</span>
        </p>
      </div>

      {/* Enunciado + Imagen opcional + Puntos y Dificultad */}
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="2. Enunciado de la pregunta" required className="sm:col-span-3">
          <textarea
            rows={3}
            value={value.promptText}
            onChange={(e) => onChange({ ...value, promptText: e.target.value })}
            placeholder={
              value.questionType === 'FILL_BLANKS'
                ? 'Ej. Completa los espacios en blanco de la siguiente oración:'
                : 'Escribe aquí la pregunta de forma clara para el estudiante...'
            }
            className={fieldInputClass(false)}
          />
        </FormField>

        {showPointsField && (
          <FormField label="Puntaje de esta pregunta">
            <input
              type="number"
              min={0.5}
              max={1000}
              step="0.5"
              value={value.points}
              onChange={(e) => onChange({ ...value, points: Number(e.target.value) || 1 })}
              className={fieldInputClass(false)}
            />
          </FormField>
        )}

        <FormField label="Nivel de dificultad">
          <SearchableSelect
            value={value.difficulty}
            onChange={(e) =>
              onChange({ ...value, difficulty: e.target.value as QuestionDifficultyCode })
            }
            className={fieldInputClass(false)}
          >
            {QUESTION_DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {QUESTION_DIFFICULTY_LABELS[d]}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        <FormField label="Imagen de apoyo (opcional)">
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" />
              {uploadingImage ? 'Subiendo...' : value.imageFileId ? 'Cambiar imagen' : 'Subir imagen'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImageUpload(f);
                }}
              />
            </label>
            {value.imageFileId && (
              <button
                type="button"
                onClick={() => onChange({ ...value, imageFileId: null })}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-red-50 hover:text-red-700"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Quitar
              </button>
            )}
          </div>
        </FormField>
      </div>

      {/* Área dinámica de respuestas según el tipo */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <p className="text-xs font-bold text-slate-900">3. Configura las respuestas correctas:</p>

        {(value.questionType === 'MULTIPLE_CHOICE_SINGLE' ||
          value.questionType === 'MULTIPLE_CHOICE_MULTI') && (
          <div className="space-y-2.5">
            {(value.configJson.options ?? []).map((opt, idx) => (
              <div key={opt.id} className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-200 font-mono text-xs font-bold text-slate-700">
                  {OPTION_LETTERS[idx] ?? idx + 1}
                </span>
                <input
                  value={opt.text}
                  onChange={(e) => {
                    const nextOpts = [...(value.configJson.options ?? [])];
                    nextOpts[idx] = { ...nextOpts[idx], text: e.target.value };
                    onChange({ ...value, configJson: { ...value.configJson, options: nextOpts } });
                  }}
                  placeholder={`Texto de la opción ${OPTION_LETTERS[idx] ?? idx + 1}...`}
                  className={fieldInputClass(false)}
                />
                <button
                  type="button"
                  onClick={() => {
                    const nextOpts = (value.configJson.options ?? []).map((o, i) => {
                      if (value.questionType === 'MULTIPLE_CHOICE_SINGLE') {
                        return { ...o, isCorrect: i === idx };
                      }
                      return i === idx ? { ...o, isCorrect: !o.isCorrect } : o;
                    });
                    onChange({ ...value, configJson: { ...value.configJson, options: nextOpts } });
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
                    opt.isCorrect
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'border border-slate-300 bg-white text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {opt.isCorrect ? 'Correcta' : 'Marcar'}
                </button>
                {(value.configJson.options?.length ?? 0) > 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpts = (value.configJson.options ?? []).filter((_, i) => i !== idx);
                      onChange({ ...value, configJson: { ...value.configJson, options: nextOpts } });
                    }}
                    className="rounded-lg p-2 text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            {(value.configJson.options?.length ?? 0) < 8 && (
              <button
                type="button"
                onClick={() => {
                  const nextOpts = [
                    ...(value.configJson.options ?? []),
                    { id: `opt_${Date.now()}`, text: '', isCorrect: false },
                  ];
                  onChange({ ...value, configJson: { ...value.configJson, options: nextOpts } });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar otra opción
              </button>
            )}
          </div>
        )}

        {value.questionType === 'TRUE_FALSE' && (
          <div className="grid max-w-md grid-cols-2 gap-3">
            {[
              { val: true, label: 'Verdadero' },
              { val: false, label: 'Falso' },
            ].map((item) => {
              const selected = Boolean(value.configJson.correctBoolean) === item.val;
              return (
                <button
                  key={String(item.val)}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...value,
                      configJson: { ...value.configJson, correctBoolean: item.val },
                    })
                  }
                  className={`flex items-center justify-center gap-2 rounded-xl border py-3 text-sm font-bold transition ${
                    selected
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        {value.questionType === 'SHORT_ANSWER' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-500">
              Escribe las palabras o frases aceptadas como correctas. El sistema ignora tildes,
              mayúsculas y espacios extra automáticamente.
            </p>
            {(value.configJson.acceptedAnswers ?? ['']).map((ans, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  value={ans}
                  onChange={(e) => {
                    const next = [...(value.configJson.acceptedAnswers ?? [''])];
                    next[idx] = e.target.value;
                    onChange({
                      ...value,
                      configJson: { ...value.configJson, acceptedAnswers: next },
                    });
                  }}
                  placeholder={`Respuesta válida #${idx + 1} (ej. Medellín)`}
                  className={fieldInputClass(false)}
                />
                {(value.configJson.acceptedAnswers?.length ?? 0) > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = (value.configJson.acceptedAnswers ?? []).filter(
                        (_, i) => i !== idx,
                      );
                      onChange({
                        ...value,
                        configJson: { ...value.configJson, acceptedAnswers: next },
                      });
                    }}
                    className="rounded-lg p-2 text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...value,
                  configJson: {
                    ...value.configJson,
                    acceptedAnswers: [...(value.configJson.acceptedAnswers ?? []), ''],
                  },
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar sinónimo o variante aceptada
            </button>
          </div>
        )}

        {value.questionType === 'MATCHING' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-500">
              Escribe cada pareja correcta (Columna A ↔ Columna B). Al estudiante se le mostrará la
              Columna B desordenada automáticamente.
            </p>
            {(value.configJson.pairs ?? []).map((pair, idx) => (
              <div key={pair.id} className="grid grid-cols-1 gap-2 sm:grid-cols-11">
                <input
                  value={pair.leftText}
                  onChange={(e) => {
                    const next = [...(value.configJson.pairs ?? [])];
                    next[idx] = { ...next[idx], leftText: e.target.value };
                    onChange({ ...value, configJson: { ...value.configJson, pairs: next } });
                  }}
                  placeholder={`Columna A #${idx + 1} (Concepto)`}
                  className={`${fieldInputClass(false)} sm:col-span-5`}
                />
                <div className="flex items-center justify-center font-bold text-slate-400">↔</div>
                <div className="flex items-center gap-2 sm:col-span-5">
                  <input
                    value={pair.rightText}
                    onChange={(e) => {
                      const next = [...(value.configJson.pairs ?? [])];
                      next[idx] = { ...next[idx], rightText: e.target.value };
                      onChange({ ...value, configJson: { ...value.configJson, pairs: next } });
                    }}
                    placeholder={`Columna B #${idx + 1} (Respuesta)`}
                    className={fieldInputClass(false)}
                  />
                  {(value.configJson.pairs?.length ?? 0) > 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = (value.configJson.pairs ?? []).filter((_, i) => i !== idx);
                        onChange({ ...value, configJson: { ...value.configJson, pairs: next } });
                      }}
                      className="rounded-lg p-2 text-red-500 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...value,
                  configJson: {
                    ...value.configJson,
                    pairs: [
                      ...(value.configJson.pairs ?? []),
                      { id: `pair_${Date.now()}`, leftText: '', rightText: '' },
                    ],
                  },
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar otra pareja
            </button>
          </div>
        )}

        {value.questionType === 'FILL_BLANKS' && (
          <div className="space-y-3">
            <FormField
              label="Oración con palabras clave entre corchetes [ ]"
              hint="Usa | para aceptar varias opciones en un mismo espacio, ej. El agua hierve a [100|cien] grados [Celsius]."
            >
              <textarea
                rows={3}
                value={value.configJson.templateText ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    configJson: { ...value.configJson, templateText: e.target.value },
                  })
                }
                placeholder="Ej. La capital de Colombia es [Bogotá] y está ubicada en la región [Andina]."
                className={fieldInputClass(false)}
              />
            </FormField>
            <div className="rounded-lg border border-blue-200 bg-white p-3 text-xs">
              <p className="font-bold text-blue-900">
                Espacios detectados automáticamente ({detectedBlanks.length}):
              </p>
              {detectedBlanks.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {detectedBlanks.map((b, i) => (
                    <span
                      key={i}
                      className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-900"
                    >
                      Espacio #{i + 1}: {b}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-slate-400">
                  Aún no has escrito ninguna palabra entre corchetes [palabra].
                </p>
              )}
            </div>
          </div>
        )}

        {value.questionType === 'OPEN_ESSAY' && (
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField
              label="Criterio o guía de revisión (solo visible para el docente)"
              className="sm:col-span-2"
            >
              <textarea
                rows={2}
                value={value.configJson.rubricHint ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    configJson: { ...value.configJson, rubricHint: e.target.value },
                  })
                }
                placeholder="Ej. Verificar que mencione al menos 2 causas y 1 consecuencia."
                className={fieldInputClass(false)}
              />
            </FormField>
            <FormField label="Límite sugerido de palabras">
              <input
                type="number"
                min={20}
                max={3000}
                value={value.configJson.maxWords ?? 300}
                onChange={(e) =>
                  onChange({
                    ...value,
                    configJson: {
                      ...value.configJson,
                      maxWords: Number(e.target.value) || null,
                    },
                  })
                }
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>
        )}
      </div>

      {/* Retroalimentación y guardado en banco */}
      <div className={showBankSaveToggle ? 'grid gap-4 sm:grid-cols-2' : 'grid grid-cols-1'}>
        <FormField
          label="Explicación / Retroalimentación pedagógica (opcional)"
          hint="Se muestra al estudiante al finalizar si habilitaste la revisión detallada."
        >
          <textarea
            rows={2}
            value={value.explanationText}
            onChange={(e) => onChange({ ...value, explanationText: e.target.value })}
            placeholder="Ej. El río Magdalena nace en el Macizo Colombiano y recorre más de 1.500 km."
            className={fieldInputClass(false)}
          />
        </FormField>

        {showBankSaveToggle && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={value.saveToBank}
                onChange={(e) => onChange({ ...value, saveToBank: e.target.checked })}
                className="h-4 w-4 rounded"
              />
              Guardar también en mi Banco de Preguntas para reutilizar
            </label>
            {value.saveToBank && (
              <div className="pt-1">
                <SearchableSelect
                  value={value.bankScope}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      bankScope: e.target.value as 'PERSONAL' | 'INSTITUTIONAL',
                    })
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="PERSONAL">Solo en mi banco personal</option>
                  <option value="INSTITUTIONAL">
                    Compartir en el Banco Institucional del colegio
                  </option>
                </SearchableSelect>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
