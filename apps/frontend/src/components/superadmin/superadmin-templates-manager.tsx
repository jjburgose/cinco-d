'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Code2,
  FileCode2,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  DOCUMENT_KINDS,
  PDF_ORIENTATIONS,
  PDF_PAGE_FORMATS,
  TEMPLATE_CATEGORIES,
  type DocumentKindCode,
  type PdfOrientationCode,
  type PdfPageFormatCode,
  type TemplateCategoryCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface SuperAdminTemplateDesignItem {
  id: string;
  packageId: string;
  category: TemplateCategoryCode;
  templateKey: string;
  name: string;
  description: string | null;
  documentKind: DocumentKindCode | null;
  layoutCode: string | null;
  renderEngine: 'BUILTIN_TS' | 'CUSTOM_MUSTACHE_SAFE';
  exclusiveTenantId: string | null;
  htmlTemplate: string;
  cssTemplate: string;
  pageFormat: PdfPageFormatCode;
  orientation: PdfOrientationCode;
  isActive: boolean;
  sortOrder: number;
  package: { id: string; code: string; name: string; minPlan: string };
  exclusiveTenant: { id: string; slug: string; name: string } | null;
}

interface SuperAdminTemplatesCatalogResponse {
  packages: Array<{
    id: string;
    code: string;
    name: string;
    minPlan: string;
    isDefault: boolean;
    isActive: boolean;
  }>;
  designs: SuperAdminTemplateDesignItem[];
  tenants: Array<{ id: string; slug: string; name: string; status: string }>;
}

interface SuperAdminTemplatesManagerProps {
  token: string;
  canOperate: boolean;
  onReloadParent?: () => Promise<void>;
}

const SAMPLE_CUSTOM_HTML = `<section style="margin-top:10px;">
  <div class="section-title">Resumen Académico Personalizado — {{grado}} ({{grupo}})</div>
  <div class="info-grid">
    <div class="info-cell span-2"><span class="info-label">Estudiante</span><span class="info-value">{{estudiante}}</span></div>
    <div class="info-cell"><span class="info-label">Documento</span><span class="info-value mono">{{documento}}</span></div>
    <div class="info-cell"><span class="info-label">Promedio</span><span class="info-value">{{promedio}}</span></div>
  </div>
  <table class="doc-table" style="margin-top:8px;">
    <thead><tr><th>Área / Asignatura</th><th class="center">Nota</th><th class="center">Desempeño</th></tr></thead>
    <tbody>
      {{#each areas}}
        <tr class="area-row"><td colspan="3">{{nombre}} (Prom: {{promedio}})</td></tr>
        {{#each asignaturas}}
          <tr><td>{{nombre}}</td><td class="center">{{nota}}</td><td class="center">{{desempeno}}</td></tr>
        {{/each}}
      {{/each}}
    </tbody>
  </table>
</section>`;

export function SuperAdminTemplatesManager({
  token,
  canOperate,
  onReloadParent,
}: SuperAdminTemplatesManagerProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'LIST' | 'FORM'>('LIST');
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<SuperAdminTemplatesCatalogResponse | null>(null);
  const [editing, setEditing] = useState<SuperAdminTemplateDesignItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    packageId: '',
    category: 'REPORT_CARD' as TemplateCategoryCode,
    documentKind: 'BOLETIN_PERIODO' as DocumentKindCode,
    templateKey: '',
    layoutCode: '',
    name: '',
    description: '',
    exclusiveTenantId: '',
    pageFormat: 'LETTER' as PdfPageFormatCode,
    orientation: 'PORTRAIT' as PdfOrientationCode,
    htmlTemplate: SAMPLE_CUSTOM_HTML,
    cssTemplate: '',
    isActive: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SuperAdminTemplatesCatalogResponse>(
        '/api/superadmin/templates/designs',
        { token },
      );
      setCatalog(res);
    } catch (err) {
      toast.error(
        'Error cargando diseños de plantillas',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  function openNew() {
    const defaultPkg = catalog?.packages.find((p) => p.isDefault) ?? catalog?.packages[0];
    setEditing(null);
    setForm({
      packageId: defaultPkg?.id ?? '',
      category: 'REPORT_CARD',
      documentKind: 'BOLETIN_PERIODO',
      templateKey: '',
      layoutCode: '',
      name: '',
      description: '',
      exclusiveTenantId: '',
      pageFormat: 'LETTER',
      orientation: 'PORTRAIT',
      htmlTemplate: SAMPLE_CUSTOM_HTML,
      cssTemplate: '',
      isActive: true,
    });
    setTab('FORM');
  }

  function openEdit(item: SuperAdminTemplateDesignItem) {
    setEditing(item);
    setForm({
      packageId: item.packageId,
      category: item.category,
      documentKind: item.documentKind ?? 'BOLETIN_PERIODO',
      templateKey: item.templateKey,
      layoutCode: item.layoutCode ?? item.templateKey,
      name: item.name,
      description: item.description ?? '',
      exclusiveTenantId: item.exclusiveTenantId ?? '',
      pageFormat: item.pageFormat,
      orientation: item.orientation,
      htmlTemplate: item.htmlTemplate,
      cssTemplate: item.cssTemplate,
      isActive: item.isActive,
    });
    setTab('FORM');
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/superadmin/templates/designs/${editing.id}`, {
          method: 'PATCH',
          token,
          body: {
            category: form.category,
            documentKind: form.documentKind,
            layoutCode: form.layoutCode.trim().toLowerCase(),
            name: form.name.trim(),
            description: form.description.trim() || null,
            exclusiveTenantId: form.exclusiveTenantId || null,
            pageFormat: form.pageFormat,
            orientation: form.orientation,
            htmlTemplate: form.htmlTemplate,
            cssTemplate: form.cssTemplate,
            isActive: form.isActive,
          },
        });
        toast.success('Diseño actualizado', form.name.trim());
      } else {
        const safeKey = form.templateKey
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '_');
        await apiFetch('/api/superadmin/templates/designs', {
          method: 'POST',
          token,
          body: {
            packageId: form.packageId,
            category: form.category,
            documentKind: form.documentKind,
            templateKey: safeKey,
            layoutCode: form.layoutCode.trim().toLowerCase() || safeKey,
            name: form.name.trim(),
            description: form.description.trim() || null,
            renderEngine: 'CUSTOM_MUSTACHE_SAFE',
            exclusiveTenantId: form.exclusiveTenantId || null,
            pageFormat: form.pageFormat,
            orientation: form.orientation,
            htmlTemplate: form.htmlTemplate,
            cssTemplate: form.cssTemplate,
            isActive: form.isActive,
          },
        });
        toast.success('Plantilla personalizada creada', form.name.trim());
      }
      setTab('LIST');
      await load();
      await onReloadParent?.();
    } catch (err) {
      toast.error('Error guardando plantilla', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: SuperAdminTemplateDesignItem) {
    if (!window.confirm(`¿Eliminar permanentemente el diseño "${item.name}"?`)) return;
    try {
      await apiFetch(`/api/superadmin/templates/designs/${item.id}`, {
        method: 'DELETE',
        token,
      });
      toast.success('Diseño eliminado', item.name);
      await load();
      await onReloadParent?.();
    } catch (err) {
      toast.error('No se pudo eliminar el diseño', err instanceof Error ? err.message : '');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-white">
            <FileCode2 className="h-5 w-5 text-blue-400" />
            Paquetes y Plantillas PDF a Medida (Entrega 2 — Multi-Tenant)
          </h1>
          <p className="text-xs text-slate-400">
            Administra los paquetes globales y crea diseños HTML/Mustache sanitizados exclusivos
            para colegios específicos (<code>exclusive_tenant_id</code>) consumiendo el mismo
            encabezado, pie y motor de firmas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recargar
          </button>
          {canOperate && tab === 'LIST' && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Nueva Plantilla a Medida
            </button>
          )}
        </div>
      </div>

      {/* Paquetes globales */}
      {catalog && (
        <div className="grid gap-4 md:grid-cols-3">
          {catalog.packages.map((pkg) => (
            <div key={pkg.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-cyan-400">{pkg.code}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                  {pkg.minPlan}
                </span>
              </div>
              <h2 className="mt-1 text-sm font-bold text-white">{pkg.name}</h2>
              {pkg.isDefault && (
                <span className="mt-2 inline-block rounded bg-blue-900/60 px-2 py-0.5 text-[10px] font-bold text-blue-200">
                  Paquete Predeterminado
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Catálogo de diseños */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <FormTabs
          dark
          tabs={[
            {
              id: 'LIST',
              label: 'Diseños Registrados',
              icon: Code2,
              badgeCount: catalog?.designs.length ?? 0,
            },
            ...(canOperate
              ? [
                  {
                    id: 'FORM',
                    label: editing ? `Editando: ${editing.name}` : 'Crear Plantilla HTML/Mustache',
                    icon: Plus,
                  },
                ]
              : []),
          ]}
          activeTab={tab}
          onChange={(id) => {
            if (id === 'FORM' && !editing) openNew();
            else setTab(id as 'LIST' | 'FORM');
          }}
        />

        {tab === 'LIST' ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2.5 pr-3">Plantilla / Clave</th>
                  <th className="py-2.5 pr-3">Informe / Motor</th>
                  <th className="py-2.5 pr-3">Paquete / Alcance</th>
                  <th className="py-2.5 pr-3">Estado</th>
                  {canOperate && <th className="py-2.5 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {(catalog?.designs ?? []).map((d) => (
                  <tr key={d.id} className="hover:bg-slate-800/40">
                    <td className="py-3 pr-3">
                      <p className="font-bold text-white">{d.name}</p>
                      <p className="font-mono text-[10px] text-slate-400">
                        {d.templateKey} {d.layoutCode ? `· layout:${d.layoutCode}` : ''}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-cyan-300">{d.documentKind || d.category}</p>
                      <span
                        className={`mt-0.5 inline-block rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          d.renderEngine === 'CUSTOM_MUSTACHE_SAFE'
                            ? 'bg-indigo-900/70 text-indigo-200'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {d.renderEngine}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <p className="text-slate-200">{d.package.name}</p>
                      {d.exclusiveTenant ? (
                        <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-amber-900/60 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          <Building2 className="h-3 w-3" />
                          Exclusivo: {d.exclusiveTenant.name}
                        </span>
                      ) : (
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-slate-400">
                          <Globe className="h-3 w-3" /> Global (por paquete)
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          d.isActive
                            ? 'bg-emerald-900/60 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {d.isActive ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    {canOperate && (
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          {(d.renderEngine === 'CUSTOM_MUSTACHE_SAFE' || d.exclusiveTenantId) && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(d)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-800 bg-rose-950/60 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-900"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-4 space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <FormField label="Paquete Padre" dark required>
                <SearchableSelect
                  disabled={Boolean(editing)}
                  value={form.packageId}
                  onValueChange={(v) => setForm({ ...form, packageId: v })}
                  options={(catalog?.packages ?? []).map((p) => ({
                    value: p.id,
                    label: `${p.name} (${p.minPlan})`,
                  }))}
                />
              </FormField>

              <FormField label="Tipo de Informe" dark required>
                <SearchableSelect
                  value={form.documentKind}
                  onValueChange={(v) =>
                    setForm({ ...form, documentKind: v as DocumentKindCode })
                  }
                  options={DOCUMENT_KINDS.map((k) => ({ value: k, label: k }))}
                />
              </FormField>

              <FormField label="Colegio Exclusivo (opcional)" dark>
                <SearchableSelect
                  value={form.exclusiveTenantId}
                  onValueChange={(v) => setForm({ ...form, exclusiveTenantId: v })}
                  options={[
                    { value: '', label: 'Global (todos los colegios con este paquete)' },
                    ...(catalog?.tenants ?? []).map((t) => ({
                      value: t.id,
                      label: `${t.name} (${t.slug})`,
                    })),
                  ]}
                />
              </FormField>

              <FormField label="Nombre del Diseño" dark required>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ej. Boletín Especial Liceo Norte"
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField label="Clave única (templateKey)" dark required>
                <input
                  required
                  disabled={Boolean(editing)}
                  value={form.templateKey}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      templateKey: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
                      layoutCode:
                        form.layoutCode ||
                        e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
                    })
                  }
                  placeholder="ej. boletin_colegio_norte"
                  className={fieldInputClass(false, true)}
                />
              </FormField>

              <FormField label="Categoría / Orientación" dark>
                <div className="grid grid-cols-2 gap-2">
                  <SearchableSelect
                    value={form.category}
                    onValueChange={(v) =>
                      setForm({ ...form, category: v as TemplateCategoryCode })
                    }
                    options={TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                  <SearchableSelect
                    value={form.orientation}
                    onValueChange={(v) =>
                      setForm({ ...form, orientation: v as PdfOrientationCode })
                    }
                    options={PDF_ORIENTATIONS.map((o) => ({ value: o, label: o }))}
                  />
                </div>
              </FormField>
            </div>

            <FormField label="Descripción" dark>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Breve explicación del formato personalizado"
                className={fieldInputClass(false, true)}
              />
            </FormField>

            <FormField
              label="Cuerpo HTML / Mustache Seguro (sanitizado automáticamente)"
              hint="Usa {{estudiante}}, {{documento}}, {{grado}}, {{grupo}}, {{promedio}}, {{#each areas}}...{{/each}}. El encabezado, firmas y QR los envuelve automáticamente el motor."
              dark
              required
            >
              <textarea
                required
                rows={10}
                value={form.htmlTemplate}
                onChange={(e) => setForm({ ...form, htmlTemplate: e.target.value })}
                className={`${fieldInputClass(false, true)} font-mono text-xs`}
              />
            </FormField>

            <FormField label="CSS Adicional (opcional — sin @import ni URLs externas)" dark>
              <textarea
                rows={4}
                value={form.cssTemplate}
                onChange={(e) => setForm({ ...form, cssTemplate: e.target.value })}
                placeholder=".mi-clase { border: 1px solid var(--brand-primary); }"
                className={`${fieldInputClass(false, true)} font-mono text-xs`}
              />
            </FormField>

            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-600"
                  />
                  Diseño activo
                </label>
                <div className="w-32">
                  <SearchableSelect
                    value={form.pageFormat}
                    onValueChange={(v) => setForm({ ...form, pageFormat: v as PdfPageFormatCode })}
                    options={PDF_PAGE_FORMATS.map((f) => ({ value: f, label: f }))}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('LIST')}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Guardando...' : 'Guardar Diseño'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
