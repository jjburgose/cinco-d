'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Integral5dGradebook } from './integral-5d-gradebook';
import { LegacyGradebookManager, type GradebookTabKey } from './gradebook-manager';
import { PartialSimpleGradebook } from './partial-simple-gradebook';
import { PerformanceOnlyGradebook } from './performance-only-gradebook';
import type { GradingWorkspaceResponse } from './types';

export interface GradebookDispatcherProps {
  token: string;
  schoolName?: string;
  roleMode: 'ADMIN' | 'TEACHER';
  initialGroupId?: string;
  initialSubjectId?: string;
  initialTab?: GradebookTabKey;
}

/**
 * Despachador Multi-Modelo de Planillas (`GradebookDispatcher`).
 * Selecciona la vista de planilla estrictamente según `workspace.gradingProfile`:
 * - `PARTIAL_SIMPLE` (Fase 5A) -> `PartialSimpleGradebook`
 * - `PERFORMANCE_ONLY` (Fase 5B) / `INTEGRAL_5D` (Fase 5C) -> estrategia correspondiente
 */
export function GradebookDispatcher(props: GradebookDispatcherProps) {
  const [workspace, setWorkspace] = useState<GradingWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<GradingWorkspaceResponse>('/api/grading/workspace', { token: props.token })
      .then((res) => {
        if (active) {
          setWorkspace(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [props.token]);

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
      </div>
    );
  }

  if (workspace && workspace.gradingProfile === 'PARTIAL_SIMPLE') {
    return (
      <PartialSimpleGradebook
        token={props.token}
        schoolName={props.schoolName}
        roleMode={props.roleMode}
        workspace={workspace}
        initialGroupId={props.initialGroupId}
        initialSubjectId={props.initialSubjectId}
        initialTab={props.initialTab === 'CONSOLIDATED' ? 'CONSOLIDATED' : 'PARTIALS'}
      />
    );
  }

  if (workspace && workspace.gradingProfile === 'PERFORMANCE_ONLY') {
    return (
      <PerformanceOnlyGradebook
        token={props.token}
        schoolName={props.schoolName}
        roleMode={props.roleMode}
        workspace={workspace}
        initialGroupId={props.initialGroupId}
        initialSubjectId={props.initialSubjectId}
        initialTab={
          props.initialTab === 'CONSOLIDATED'
            ? 'CONSOLIDATED'
            : props.initialTab === 'INDICATORS'
              ? 'BANK'
              : 'GRADES'
        }
      />
    );
  }

  if (workspace && workspace.gradingProfile === 'INTEGRAL_5D') {
    return (
      <Integral5dGradebook
        token={props.token}
        schoolName={props.schoolName}
        roleMode={props.roleMode}
        workspace={workspace}
        initialGroupId={props.initialGroupId}
        initialSubjectId={props.initialSubjectId}
        initialTab={
          props.initialTab === 'CONSOLIDATED'
            ? 'CONSOLIDATED'
            : props.initialTab === 'INDICATORS'
              ? 'PERFORMANCES'
              : 'GRADES'
        }
      />
    );
  }

  return <LegacyGradebookManager {...props} />;
}
