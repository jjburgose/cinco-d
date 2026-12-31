import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_CATALOG_TOUR_IDS,
  ADMIN_GENERAL_TOUR,
  getAdminSectionTour,
} from '../tours/admin-tours';
import {
  SETUP_PASSWORD_TOUR,
  SUPERADMIN_LOGIN_TOUR,
  TENANT_LOGIN_TOUR,
} from '../tours/auth-tours';
import {
  buildFamilyGeneralTour,
  getFamilyCatalogTourIds,
  getFamilySectionTour,
} from '../tours/family-tours';
import {
  PLATFORM_ROOT_TOUR,
  PUBLIC_ABOUT_TOUR,
  PUBLIC_CONTACT_TOUR,
  PUBLIC_DOCS_TOUR,
  PUBLIC_HOME_TOUR,
  PUBLIC_MEMORIES_TOUR,
  PUBLIC_VERIFY_TOUR,
  buildPublicRegistrationTour,
} from '../tours/public-tours';
import {
  SUPERADMIN_CATALOG_TOUR_IDS,
  SUPERADMIN_GENERAL_TOUR,
  getSuperAdminSectionTour,
} from '../tours/superadmin-tours';
import {
  TEACHER_CATALOG_TOUR_IDS,
  TEACHER_GENERAL_TOUR,
  getTeacherSectionTour,
} from '../tours/teacher-tours';
import { clearSeenTours, markTourAsSeen, readSeenTours } from '../storage';
import type { HelpTourDefinition } from '../types';

const ALL_ADMIN_SECTIONS = [
  'DASHBOARD',
  'CONFIG_SUMMARY',
  'INSTITUTION',
  'GLOBAL_SETTINGS',
  'CONFIG_SMTP',
  'CAMPUSES',
  'ACADEMIC_YEARS',
  'ACADEMIC_SHIFTS',
  'ACADEMIC_GRADES',
  'ACADEMIC_GROUP_CATALOG',
  'ACADEMIC_GROUPS',
  'ACADEMIC_PUBLIC_ADMISSIONS',
  'ENROLLMENT_REQUIREMENTS',
  'CONFIG_SIGNATURES',
  'CONFIG_REPORTS',
  'MY_PROFILE',
  'MY_SIGNATURE',
  'ENROLLMENT_INSCRIPTIONS',
  'ENROLLMENT_STUDENTS',
  'ENROLLMENT_GUARDIANS',
  'ENROLLMENT_MATRICULAS',
  'ENROLLMENT_TRANSFERS',
  'ENROLLMENT_PROMOTION',
  'ENROLLMENT_CAUSES',
  'ACADEMIC_AREAS',
  'ACADEMIC_SUBJECTS',
  'ACADEMIC_CURRICULUM',
  'ACADEMIC_TEACHERS',
  'ACADEMIC_ASSIGNMENTS',
  'ACADEMIC_COORDINATORS',
  'GRADING_SCALE',
  'GRADING_PERIODS',
  'GRADING_GRADEBOOK',
  'LESSON_PLANS',
  'QUESTION_BANK',
  'ATTENDANCE_CONTROL',
  'REPORT_DETAIL',
  'REPORTS_HISTORY',
  'REPORTS_TEMPLATES',
  'REPORTS_CATALOG',
  'DOCUMENTS_PDF',
  'WEB_DESIGN',
  'LANDING_HERO',
  'LANDING_POSTS',
  'LANDING_MEMORIES',
  'LANDING_DOCS',
  'LANDING_PQRS',
  'MODULES',
  'ACCESS',
  'USERS',
] as const;

const ALL_TEACHER_SECTIONS = [
  'groups',
  'grades',
  'attendance',
  'lesson_plans',
  'question_bank',
  'rosters',
  'profile',
] as const;

const ALL_FAMILY_SECTIONS = ['dashboard', 'activities', 'reports', 'profile'] as const;

const ALL_SUPERADMIN_SECTIONS = [
  'OVERVIEW',
  'TENANTS',
  'PROVISION',
  'MODULES',
  'REPORTS',
  'TEMPLATES',
  'SMTP',
  'MIGRATIONS',
  'AUDIT',
  'TEAM',
] as const;

function assertValidTour(tour: HelpTourDefinition) {
  assert.ok(tour.id.trim().length > 0, 'El tour debe tener id');
  assert.ok(tour.title.trim().length > 0, `Tour ${tour.id} debe tener title`);
  assert.ok(tour.steps.length > 0, `Tour ${tour.id} debe tener al menos 1 paso`);
  const seenStepIds = new Set<string>();
  for (const step of tour.steps) {
    assert.ok(step.id.trim().length > 0, `Paso sin id en ${tour.id}`);
    assert.equal(
      seenStepIds.has(step.id),
      false,
      `ID de paso duplicado "${step.id}" en tour ${tour.id}`,
    );
    seenStepIds.add(step.id);
    assert.ok(step.title.trim().length > 0, `Paso ${step.id} sin título en ${tour.id}`);
    assert.ok(
      step.description.trim().length > 0,
      `Paso ${step.id} sin descripción en ${tour.id}`,
    );
  }
}

describe('Help Tour — Cobertura e integridad de definiciones', () => {
  it('cubre todas las vistas públicas y de autenticación con IDs únicos', () => {
    const tours: HelpTourDefinition[] = [
      PLATFORM_ROOT_TOUR,
      PUBLIC_HOME_TOUR,
      PUBLIC_ABOUT_TOUR,
      PUBLIC_CONTACT_TOUR,
      PUBLIC_DOCS_TOUR,
      PUBLIC_MEMORIES_TOUR,
      buildPublicRegistrationTour('INSCRIPTION'),
      buildPublicRegistrationTour('REGISTRATION'),
      PUBLIC_VERIFY_TOUR,
      TENANT_LOGIN_TOUR,
      SETUP_PASSWORD_TOUR,
      SUPERADMIN_LOGIN_TOUR,
    ];

    const ids = new Set<string>();
    for (const t of tours) {
      assertValidTour(t);
      assert.equal(ids.has(t.id), false, `Tour ID duplicado: ${t.id}`);
      ids.add(t.id);
    }
  });

  it('cubre las 49 secciones de /admin con recorridos dedicados (sin genéricos)', () => {
    assertValidTour(ADMIN_GENERAL_TOUR);
    const ids = new Set<string>([ADMIN_GENERAL_TOUR.id]);

    for (const sec of ALL_ADMIN_SECTIONS) {
      const tour = getAdminSectionTour(sec);
      assertValidTour(tour);
      assert.notEqual(
        tour.title,
        'Guía del Módulo Activo',
        `La sección ${sec} cayó en tour genérico`,
      );
      assert.equal(ids.has(tour.id), false, `ID duplicado en /admin: ${tour.id}`);
      ids.add(tour.id);
      assert.ok(
        ADMIN_CATALOG_TOUR_IDS.includes(tour.id),
        `Falta ${tour.id} en ADMIN_CATALOG_TOUR_IDS`,
      );
    }

    const customReportTour = getAdminSectionTour('REPORT_DETAIL', {
      selectedReportName: 'Boletín 5D por Periodo',
    });
    assert.equal(customReportTour.title, 'Guía: Boletín 5D por Periodo');
  });

  it('cubre todas las secciones de /docente, /familia y /superadmin', () => {
    assertValidTour(TEACHER_GENERAL_TOUR);
    for (const sec of ALL_TEACHER_SECTIONS) {
      const t = getTeacherSectionTour(sec);
      assertValidTour(t);
      assert.ok(TEACHER_CATALOG_TOUR_IDS.includes(t.id));
    }

    for (const isStudent of [true, false]) {
      const gen = buildFamilyGeneralTour(isStudent);
      assertValidTour(gen);
      const catalog = getFamilyCatalogTourIds(isStudent);
      assert.ok(catalog.includes(gen.id));
      for (const sec of ALL_FAMILY_SECTIONS) {
        const t = getFamilySectionTour(sec, isStudent);
        assertValidTour(t);
        assert.ok(catalog.includes(t.id));
      }
    }

    assertValidTour(SUPERADMIN_GENERAL_TOUR);
    for (const sec of ALL_SUPERADMIN_SECTIONS) {
      const t = getSuperAdminSectionTour(sec, false);
      assertValidTour(t);
      assert.ok(SUPERADMIN_CATALOG_TOUR_IDS.includes(t.id));
    }
    const manageTour = getSuperAdminSectionTour('TENANTS', true);
    assertValidTour(manageTour);
    assert.equal(manageTour.id, 'superadmin:section:TENANT_MANAGE');
    assert.ok(SUPERADMIN_CATALOG_TOUR_IDS.includes(manageTour.id));
  });

  it('persiste, aísla y reinicia tours vistos por scopeKey en localStorage', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };

    try {
      const scopeA = 'admin:demo:u1:SCHOOL_ADMIN';
      const scopeB = 'teacher:demo:u2';

      assert.deepEqual(readSeenTours(scopeA), []);
      markTourAsSeen(scopeA, 'admin:section:DASHBOARD');
      markTourAsSeen(scopeA, 'admin:section:DASHBOARD'); // idempotente
      markTourAsSeen(scopeA, 'admin:general-overview');
      markTourAsSeen(scopeB, 'teacher:section:groups');

      assert.deepEqual(readSeenTours(scopeA), [
        'admin:section:DASHBOARD',
        'admin:general-overview',
      ]);
      assert.deepEqual(readSeenTours(scopeB), ['teacher:section:groups']);

      clearSeenTours(scopeA);
      assert.deepEqual(readSeenTours(scopeA), []);
      assert.deepEqual(readSeenTours(scopeB), ['teacher:section:groups']);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
