'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Award, CalendarCheck, ExternalLink, FileText, GraduationCap, ShieldAlert } from 'lucide-react';
import {
  AccordionSidebarShell,
  type SidebarAccordionGroup,
} from '@/components/layout/accordion-sidebar-shell';

export default function FamilyShellPage() {
  const [active, setActive] = useState('reports');

  const groups: SidebarAccordionGroup[] = [
    {
      id: 'academic',
      label: 'Seguimiento Académico',
      icon: GraduationCap,
      defaultOpen: true,
      items: [
        { id: 'reports', label: 'Boletines y Certificados QR', icon: FileText },
        { id: 'grades', label: 'Desempeños 5D Parciales', icon: Award, disabled: true, disabledLabel: 'Fase 5' },
        { id: 'attendance', label: 'Asistencia e Inasistencias', icon: CalendarCheck, disabled: true, disabledLabel: 'Fase 5' },
      ],
    },
    {
      id: 'convivencia',
      label: 'Convivencia',
      icon: ShieldAlert,
      defaultOpen: true,
      items: [
        { id: 'observer', label: 'Observador Autorizado', icon: ShieldAlert, disabled: true, disabledLabel: 'Fase 7' },
      ],
    },
  ];

  return (
    <AccordionSidebarShell
      brandTitle="Portal Familias y Estudiantes"
      brandSubtitle="Consulta segura vinculada a estudiante"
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
        <h1 className="text-lg font-bold text-slate-900">Portal Familias — CINCO D (5D)</h1>
        <p className="mt-2 text-sm text-slate-600">
          Estructura de menú acordeón preparada para boletines PDF con QR, seguimiento de desempeños y observador (Fases 5 a 7).
        </p>
      </div>
    </AccordionSidebarShell>
  );
}
