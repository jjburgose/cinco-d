'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Award, BookOpen, CalendarCheck, ClipboardList, ExternalLink, FileWarning, Users } from 'lucide-react';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';

export default function TeacherShellPage() {
  const [active, setActive] = useState('groups');

  const groups: SidebarAccordionGroup[] = [
    {
      id: 'load',
      label: 'Mi Carga Académica',
      icon: BookOpen,
      defaultOpen: true,
      items: [
        { id: 'groups', label: 'Mis Grupos y Asignaturas', icon: Users },
        { id: 'grades', label: 'Planillas 5D por Periodo', icon: Award, disabled: true, disabledLabel: 'Fase 5' },
        { id: 'attendance', label: 'Control de Asistencia', icon: CalendarCheck, disabled: true, disabledLabel: 'Fase 5' },
      ],
    },
    {
      id: 'welfare',
      label: 'Convivencia Escolar',
      icon: ClipboardList,
      defaultOpen: true,
      items: [
        { id: 'observer', label: 'Observador del Estudiante', icon: FileWarning, disabled: true, disabledLabel: 'Fase 7' },
      ],
    },
  ];

  return (
    <AccordionSidebarShell
      brandTitle="Workspace Docente 5D"
      brandSubtitle="Acceso sujeto a políticas ABAC (carga y ventana)"
      groups={groups}
      activeItemId={active}
      onSelectItem={setActive}
      headerActions={
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Portal Público
        </Link>
      }
    >
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">Espacio Docente — CINCO D (5D)</h1>
        <p className="mt-2 text-sm text-slate-600">
          El menú acordeón y la arquitectura ABAC docente están listos. Los módulos de planillas 5D y asistencia se activan en la Fase 5.
        </p>
      </div>
    </AccordionSidebarShell>
  );
}
