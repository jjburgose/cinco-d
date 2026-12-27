'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Copy,
  Filter,
  List,
  Loader2,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  QUESTION_DIFFICULTIES,
  QUESTION_DIFFICULTY_LABELS,
  QUESTION_TYPE_CATALOG,
  type QuestionDifficultyCode,
  type QuestionTypeCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { GradingWorkspaceResponse } from '@/components/grading/types';
import {
  QuestionEditorForm,
  buildDefaultQuestionValue,
  type QuestionEditorValue,
} from './question-editor-form';

export interface QuestionBankListItem {
  id: string;
  subjectId: string;
  gradeLevelId: string | null;
  learningPerformanceId: string | null;
  authorUserId: string;
  scope: 'PERSONAL' | 'INSTITUTIONAL';
  questionType: QuestionTypeCode;
  difficulty: QuestionDifficultyCode;
  promptText: string;
  imageFileId: string | null;
  configJson: QuestionEditorValue['configJson'];
  explanationText: string | null;
  defaultPoints: number;
  tags: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  subject: { id: string; code: string; name: string } | null;
  gradeLevel: { id: string; code: string; name: string } | null;
  learningPerformance: { id: string; code: string; title: string } | null;
  authorName: string | null;
  usageCount: number;
}

interface QuestionBankManagerProps {
  token: string;
  roleMode: 'ADMIN' | 'TEACHER';
  pickerMode?: boolean;
  fixedSubjectId?: string;
  excludeIds?: string[];
  onConfirmSelection?: (questionIds: string[]) => void;
  onCancelPicker?: () => void;
}

const QUESTION_TYPE_MAP = new Map(QUESTION_TYPE_CATALOG.map((item) => [item.code, item]));

export function QuestionBankManager({
  token,
  roleMode,
  pickerMode = false,
  fixedSubjectId,
  excludeIds = [],
  onConfirmSelection,
  onCancelPicker,
}: QuestionBankManagerProps) {
  const toast = useToast();

  const [workspace, setWorkspace] = useState<GradingWorkspaceResponse | null>(null);
  const [items, setItems] = useState<QuestionBankListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filtros
  const [subjectId, setSubjectId] = useState<string>(fixedSubjectId ?? 'ALL');
  const [gradeLevelId, setGradeLevelId] = useState<string>('ALL');
  const [questionType, setQuestionType] = useState<string>('ALL');
  const [difficulty, setDifficulty] = useState<string>('ALL');
  const [scopeFilter, setScopeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Selección (pickerMode)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Pestaña activa (patrón CRUD LIST / FORM en modo standalone)
  const [activeTab, setActiveTab] = useState<'LIST' | 'FORM'>('LIST');
  const [editingItem, setEditingItem] = useState<QuestionBankListItem | null>(null);
  const [formSubjectId, setFormSubjectId] = useState<string>(fixedSubjectId ?? '');
  const [formGradeLevelId, setFormGradeLevelId] = useState<string>('');
  const [formScope, setFormScope] = useState<'PERSONAL' | 'INSTITUTIONAL'>(
    roleMode === 'ADMIN' ? 'INSTITUTIONAL' : 'PERSONAL',
  );
  const [editorValue, setEditorValue] = useState<QuestionEditorValue>(buildDefaultQuestionValue());

  useEffect(() => {
    let active = true;
    apiFetch<GradingWorkspaceResponse>('/api/grading/workspace', { token })
      .then((ws) => {
        if (!active) return;
        setWorkspace(ws);
        if (!fixedSubjectId && ws.subjects.length > 0 && !formSubjectId) {
          setFormSubjectId(ws.subjects[0].id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, fixedSubjectId]);

  const gradeLevels = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string; sortOrder: number }>();
    for (const g of workspace?.groups ?? []) {
      if (!map.has(g.gradeLevel.id)) {
        map.set(g.gradeLevel.id, {
          id: g.gradeLevel.id,
          code: g.gradeLevel.code,
          name: g.gradeLevel.name,
          sortOrder: g.gradeLevel.sortOrder,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [workspace]);

  const subjects = useMemo(() => {
    if (workspace?.subjects && workspace.subjects.length > 0) {
      return workspace.subjects;
    }
    return [];
  }, [workspace]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      const effectiveSubject = fixedSubjectId ?? (subjectId !== 'ALL' ? subjectId : undefined);
      if (effectiveSubject) params.set('subjectId', effectiveSubject);
      if (gradeLevelId !== 'ALL') params.set('gradeLevelId', gradeLevelId);
      if (questionType !== 'ALL') params.set('questionType', questionType);
      if (difficulty !== 'ALL') params.set('difficulty', difficulty);
      if (scopeFilter !== 'ALL') params.set('scope', scopeFilter);
      if (search.trim()) params.set('search', search.trim());

      const qs = params.toString();
      const res = await apiFetch<QuestionBankListItem[]>(
        `/api/question-bank${qs ? `?${qs}` : ''}`,
        { token },
      );
      setItems(res);
    } catch (err) {
      toast.error(
        'No se pudo cargar el Banco de Preguntas',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [
    token,
    fixedSubjectId,
    subjectId,
    gradeLevelId,
    questionType,
    difficulty,
    scopeFilter,
    search,
    toast,
  ]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  function openCreateTab() {
    setEditingItem(null);
    setFormSubjectId(
      fixedSubjectId ?? (subjectId !== 'ALL' ? subjectId : (subjects[0]?.id ?? '')),
    );
    setFormGradeLevelId(gradeLevelId !== 'ALL' ? gradeLevelId : '');
    setFormScope(roleMode === 'ADMIN' ? 'INSTITUTIONAL' : 'PERSONAL');
    setEditorValue(buildDefaultQuestionValue('MULTIPLE_CHOICE_SINGLE'));
    setActiveTab('FORM');
  }

  function openEditTab(item: QuestionBankListItem) {
    setEditingItem(item);
    setFormSubjectId(item.subjectId);
    setFormGradeLevelId(item.gradeLevelId ?? '');
    setFormScope(item.scope);
    setEditorValue({
      questionType: item.questionType,
      difficulty: item.difficulty,
      promptText: item.promptText,
      imageFileId: item.imageFileId,
      points: item.defaultPoints,
      explanationText: item.explanationText ?? '',
      saveToBank: true,
      bankScope: item.scope,
      configJson: item.configJson ?? {},
    });
    setActiveTab('FORM');
  }

  function handleBackToList() {
    setEditingItem(null);
    setActiveTab('LIST');
  }

  async function handleSaveQuestion(keepCreating = false) {
    if (!formSubjectId) {
      toast.warning('Selecciona una asignatura', 'Debes asociar la pregunta a una asignatura.');
      return;
    }
    if (!editorValue.promptText.trim() || editorValue.promptText.trim().length < 3) {
      toast.warning('Escribe el enunciado', 'La pregunta debe tener un enunciado claro.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        subjectId: formSubjectId,
        gradeLevelId: formGradeLevelId || null,
        scope: formScope,
        questionType: editorValue.questionType,
        difficulty: editorValue.difficulty,
        promptText: editorValue.promptText.trim(),
        imageFileId: editorValue.imageFileId ?? null,
        configJson: editorValue.configJson,
        explanationText: editorValue.explanationText.trim() || null,
        defaultPoints: editorValue.points || 10,
      };

      if (editingItem) {
        await apiFetch(`/api/question-bank/${editingItem.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        toast.success('Pregunta actualizada', 'Los cambios ya están guardados en el banco.');
      } else {
        await apiFetch('/api/question-bank', {
          method: 'POST',
          token,
          body: payload,
        });
        toast.success(
          'Pregunta creada',
          keepCreating
            ? 'Guardada en el banco. El formulario está listo para la siguiente pregunta.'
            : 'Ahora podrás reutilizarla en cualquier evaluación en línea.',
        );
      }

      if (keepCreating && !editingItem) {
        const fresh = buildDefaultQuestionValue(editorValue.questionType);
        setEditorValue({
          ...fresh,
          difficulty: editorValue.difficulty,
          points: editorValue.points || 10,
        });
      } else {
        setEditingItem(null);
        setActiveTab('LIST');
      }
      await loadQuestions();
    } catch (err) {
      toast.error(
        'No se pudo guardar la pregunta',
        err instanceof Error ? err.message : 'Verifica las opciones y respuestas correctas.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDuplicate(item: QuestionBankListItem) {
    try {
      await apiFetch(`/api/question-bank/${item.id}/duplicate`, {
        method: 'POST',
        token,
      });
      toast.success('Pregunta duplicada', 'Se creó una copia en tu banco personal.');
      await loadQuestions();
    } catch (err) {
      toast.error('No se pudo duplicar', err instanceof Error ? err.message : '');
    }
  }

  async function handleDelete(item: QuestionBankListItem) {
    if (!window.confirm('¿Deseas eliminar esta pregunta del banco?')) return;
    try {
      await apiFetch(`/api/question-bank/${item.id}`, {
        method: 'DELETE',
        token,
      });
      toast.info('Pregunta eliminada', 'La pregunta fue retirada del banco.');
      await loadQuestions();
    } catch (err) {
      toast.error('No se pudo eliminar', err instanceof Error ? err.message : '');
    }
  }

  function togglePick(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const excludeSet = useMemo(() => new Set(excludeIds), [excludeIds]);
  const visibleItems = useMemo(
    () => (pickerMode ? items.filter((i) => !excludeSet.has(i.id)) : items),
    [items, pickerMode, excludeSet],
  );

  const showListView = pickerMode || activeTab === 'LIST';

  return (
    <div
      className={
        pickerMode
          ? 'space-y-4'
          : 'space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm'
      }
    >
      {/* Encabezado y pestañas CRUD estándar (solo modo standalone) */}
      {!pickerMode && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">
                  Banco de Preguntas Reutilizable
                </h1>
                <p className="text-xs text-slate-500">
                  Crea una sola vez y reutiliza tus preguntas con autocalificación en evaluaciones
                  en línea y sorteos aleatorios.
                </p>
              </div>
            </div>
          </div>

          <FormTabs
            activeTab={activeTab}
            onChange={(id) => {
              const next = id as 'LIST' | 'FORM';
              if (next === 'FORM') {
                if (!editingItem) openCreateTab();
                else setActiveTab('FORM');
              } else {
                handleBackToList();
              }
            }}
            tabs={[
              {
                id: 'LIST',
                label: 'Banco de Preguntas',
                icon: List,
                badgeCount: visibleItems.length,
              },
              {
                id: 'FORM',
                label: editingItem ? 'Editando Pregunta' : 'Nueva Pregunta',
                icon: editingItem ? Pencil : Plus,
              },
            ]}
          />
        </>
      )}

      {/* PESTAÑA LISTADO / MODO SELECTOR */}
      {showListView && (
        <div className="space-y-4">
          {/* Filtros */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-700">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              Filtrar preguntas ({visibleItems.length})
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className={fixedSubjectId ? 'sm:col-span-2 lg:col-span-2' : ''}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por texto de pregunta..."
                    className={`${fieldInputClass()} pl-9`}
                  />
                </div>
              </div>

              {!fixedSubjectId && (
                <SearchableSelect
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  searchPlaceholder="Asignatura..."
                  className={fieldInputClass()}
                >
                  <option value="ALL">Todas las asignaturas</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              )}

              <SearchableSelect
                value={gradeLevelId}
                onChange={(e) => setGradeLevelId(e.target.value)}
                searchPlaceholder="Grado..."
                className={fieldInputClass()}
              >
                <option value="ALL">Todos los grados</option>
                {gradeLevels.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </SearchableSelect>

              <SearchableSelect
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value)}
                searchPlaceholder="Tipo de pregunta..."
                className={fieldInputClass()}
              >
                <option value="ALL">Todos los tipos</option>
                {QUESTION_TYPE_CATALOG.map((qt) => (
                  <option key={qt.code} value={qt.code}>
                    {qt.label}
                  </option>
                ))}
              </SearchableSelect>

              <SearchableSelect
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                searchPlaceholder="Dificultad..."
                className={fieldInputClass()}
              >
                <option value="ALL">Toda dificultad</option>
                {QUESTION_DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {QUESTION_DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </SearchableSelect>

              <SearchableSelect
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value)}
                searchPlaceholder="Alcance..."
                className={fieldInputClass()}
              >
                <option value="ALL">Mi banco + Colegio</option>
                <option value="PERSONAL">Solo mis preguntas</option>
                <option value="INSTITUTIONAL">Banco institucional</option>
              </SearchableSelect>
            </div>
          </div>

          {/* Lista de preguntas */}
          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-10 text-center">
              <Sparkles className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-bold text-slate-800">
                Aún no hay preguntas que coincidan con este filtro
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {pickerMode
                  ? 'Puedes crear preguntas nuevas desde la pestaña "Nueva Pregunta" del Paso 2 o ajustar los filtros.'
                  : 'Abre la pestaña "Nueva Pregunta" para crear tu primera pregunta en menos de 1 minuto.'}
              </p>
              {!pickerMode && (
                <button
                  type="button"
                  onClick={openCreateTab}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-95"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Plus className="h-4 w-4" />
                  Crear mi primera pregunta
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {visibleItems.map((item) => {
                const meta = QUESTION_TYPE_MAP.get(item.questionType);
                const isPicked = selectedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={pickerMode ? () => togglePick(item.id) : undefined}
                    className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
                      pickerMode ? 'cursor-pointer hover:border-indigo-300' : 'border-slate-200'
                    } ${isPicked ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-300' : 'border-slate-200'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {pickerMode && (
                          <div className="mt-0.5 shrink-0 text-indigo-600">
                            {isPicked ? (
                              <CheckSquare className="h-5 w-5" />
                            ) : (
                              <Square className="h-5 w-5 text-slate-400" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                              {meta?.label ?? item.questionType}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                meta?.isAutoGradable
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {meta?.isAutoGradable ? 'Autocalificable' : 'Revisión docente'}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {QUESTION_DIFFICULTY_LABELS[item.difficulty]}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                item.scope === 'INSTITUTIONAL'
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {item.scope === 'INSTITUTIONAL' ? 'Institucional' : 'Personal'}
                            </span>
                            {item.subject && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                {item.subject.name}
                              </span>
                            )}
                            {item.gradeLevel && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                {item.gradeLevel.name}
                              </span>
                            )}
                            <span className="text-[10px] font-semibold text-slate-400">
                              {item.defaultPoints} pts · Usada {item.usageCount}x
                            </span>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-sm font-semibold text-slate-900">
                            {item.promptText}
                          </p>
                          {item.explanationText && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              Retroalimentación: {item.explanationText}
                            </p>
                          )}
                        </div>
                      </div>

                      {!pickerMode && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditTab(item)}
                            title="Editar pregunta"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicate(item)}
                            title="Duplicar en 1 clic"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            title="Eliminar pregunta"
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Barra inferior de confirmación en pickerMode */}
          {pickerMode && (
            <div className="sticky bottom-0 flex items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/95 p-3 shadow-md backdrop-blur">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                <CheckCircle2 className="h-4 w-4 text-indigo-600" />
                {selectedIds.length === 0
                  ? 'Haz clic en las preguntas que deseas traer a esta evaluación'
                  : `${selectedIds.length} pregunta${selectedIds.length === 1 ? '' : 's'} seleccionada${selectedIds.length === 1 ? '' : 's'}`}
              </div>
              <div className="flex items-center gap-2">
                {onCancelPicker && (
                  <button
                    type="button"
                    onClick={onCancelPicker}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => onConfirmSelection?.(selectedIds)}
                  className="rounded-xl px-4 py-1.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  Agregar {selectedIds.length > 0 ? `(${selectedIds.length})` : ''} a la Evaluación
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA FORMULARIO: CREAR / EDITAR PREGUNTA A ANCHO COMPLETO */}
      {!pickerMode && activeTab === 'FORM' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {editingItem ? 'Editando Pregunta del Banco' : 'Nueva Pregunta en el Banco'}
              </h2>
              <p className="text-xs text-slate-500">
                Clasifica la pregunta, elige el tipo con tarjetas visuales y marca la respuesta
                correcta para calificación automática.
              </p>
            </div>
            <button
              type="button"
              onClick={handleBackToList}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al Banco
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <p className="mb-3 text-xs font-bold text-slate-800">
              Ubicación en el Banco de Preguntas
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Asignatura" required>
                <SearchableSelect
                  value={formSubjectId}
                  onChange={(e) => setFormSubjectId(e.target.value)}
                  disabled={Boolean(editingItem)}
                  searchPlaceholder="Buscar asignatura..."
                  className={fieldInputClass()}
                >
                  <option value="">Selecciona asignatura...</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Grado (opcional)">
                <SearchableSelect
                  value={formGradeLevelId}
                  onChange={(e) => setFormGradeLevelId(e.target.value)}
                  searchPlaceholder="Buscar grado..."
                  className={fieldInputClass()}
                >
                  <option value="">Aplica a cualquier grado</option>
                  {gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Visibilidad del banco">
                <SearchableSelect
                  value={formScope}
                  onChange={(e) => setFormScope(e.target.value as 'PERSONAL' | 'INSTITUTIONAL')}
                  className={fieldInputClass()}
                >
                  <option value="PERSONAL">Solo para mí (Personal)</option>
                  <option value="INSTITUTIONAL">Compartida con el colegio</option>
                </SearchableSelect>
              </FormField>
            </div>
          </div>

          <QuestionEditorForm
            token={token}
            value={editorValue}
            onChange={setEditorValue}
            showBankSaveToggle={false}
            showPointsField
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleBackToList}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {!editingItem && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveQuestion(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Guardar y crear otra
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveQuestion(false)}
                className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {editingItem ? 'Guardar Cambios' : 'Guardar en el Banco'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
