import 'dotenv/config';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import mysql from 'mysql2/promise';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import { syncTenantAcademicYearStatuses } from './lib/sync-academic-year-statuses';
import { syncTenantDefaultDocumentTemplates } from './lib/default-document-templates';
import { syncTenantDefaultEnrollmentRequirements } from './lib/default-enrollment-requirements';
import { syncTenantDefaultEnrollmentStatuses } from './lib/default-enrollment-statuses';
import { syncTenantDefaultRbac } from './lib/default-rbac';
import { syncTenantGradingPhase5A } from './lib/sync-grading-phase5a';
import { syncTenantGradingPhase5B } from './lib/sync-grading-phase5b';
import { syncTenantGradingPhase5C } from './lib/sync-grading-phase5c';
import { syncTenantInitialSignatures } from './lib/sync-signatures';

type GradingProfileCode = 'PARTIAL_SIMPLE' | 'PERFORMANCE_ONLY' | 'INTEGRAL_5D';
type DocumentTypeCode = 'RC' | 'TI' | 'CC' | 'CE' | 'PPT' | 'NES' | 'PASAPORTE' | 'OTHER';
type EnrollmentStatusCode =
  | 'INSCRITO'
  | 'MATRICULADO'
  | 'PROMOVIDO'
  | 'REPROBADO'
  | 'RETIRADO'
  | 'GRADUADO'
  | 'SANCIONADO'
  | 'CANCELADO';

function parseCliArgs(argv: string[]): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eqIdx = arg.indexOf('=');
    if (eqIdx > 2) {
      parsed[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
    } else if (arg.length > 2) {
      parsed[arg.slice(2)] = 'true';
    }
  }
  return parsed;
}

function cleanStr(val: unknown, maxLen?: number): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return maxLen && s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function round1(n: number): number {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

/**
 * Normaliza una nota histórica de AVACOL a la escala vigente (ej. 1.0–5.0).
 * - Si el año usó escala histórica 1–10 (`isTenScale = true`, p. ej. 2010–2012), aplica
 *   mapeo lineal por tramo preservando el nivel nacional exacto:
 *     1.0–5.9 (BAJO)     -> 1.0–2.9
 *     6.0–7.9 (BASICO)   -> 3.0–3.9
 *     8.0–8.9 (ALTO)     -> 4.0–4.5
 *     9.0–10.0 (SUPERIOR)-> 4.6–5.0
 * - Corrige errores de digitación históricos sin punto decimal (ej. 35 -> 3.5, 60 -> 6.0).
 */
function normalizeAvacolScore(
  rawValue: number,
  isTenScale: boolean,
  scaleMin: number,
  scaleMax: number,
): number {
  let v = Number(rawValue);
  if (!Number.isFinite(v) || v <= 0) return scaleMin;

  if (isTenScale) {
    if (v > 10 && v <= 100) v = v / 10;
    v = clamp(v, 1.0, 10.0);
    let mapped: number;
    if (v < 6.0) {
      mapped = 1.0 + ((v - 1.0) / 4.9) * 1.9;
    } else if (v < 8.0) {
      mapped = 3.0 + ((v - 6.0) / 1.9) * 0.9;
    } else if (v < 9.0) {
      mapped = 4.0 + ((v - 8.0) / 0.9) * 0.5;
    } else {
      mapped = 4.6 + ((v - 9.0) / 1.0) * 0.4;
    }
    return clamp(round1(mapped), scaleMin, scaleMax);
  }

  if (v > scaleMax && v <= scaleMax * 10) {
    v = v / 10;
  }
  return clamp(round1(v), scaleMin, scaleMax);
}

function mapDocumentType(idTipoDoc: number | null | undefined): DocumentTypeCode {
  switch (Number(idTipoDoc)) {
    case 1:
      return 'CC';
    case 2:
      return 'TI';
    case 3:
      return 'CE';
    case 5:
      return 'RC';
    case 8:
      return 'NES';
    case 10:
    case 13:
      return 'PPT';
    default:
      return 'OTHER';
  }
}

function mapEnrollmentStatus(idEstado: number | null | undefined): EnrollmentStatusCode {
  switch (Number(idEstado)) {
    case 1:
      return 'INSCRITO';
    case 2:
      return 'MATRICULADO';
    case 3:
      return 'PROMOVIDO';
    case 4:
      return 'REPROBADO';
    case 5:
      return 'RETIRADO';
    case 6:
      return 'GRADUADO';
    case 7:
      return 'SANCIONADO';
    case 8:
      return 'CANCELADO';
    default:
      return 'INSCRITO';
  }
}

function enrollmentStatusRank(status: EnrollmentStatusCode): number {
  switch (status) {
    case 'MATRICULADO':
      return 7;
    case 'PROMOVIDO':
      return 6;
    case 'REPROBADO':
      return 5;
    case 'GRADUADO':
      return 4;
    case 'INSCRITO':
      return 3;
    case 'RETIRADO':
      return 2;
    case 'SANCIONADO':
      return 1;
    case 'CANCELADO':
      return 0;
  }
}

function mapEducationLevel(idNivel: number, gradeCode: string): string {
  const numCode = Number.parseInt(gradeCode, 10);
  if (Number.isFinite(numCode) && numCode >= 20 && numCode <= 26) {
    return 'CLEI';
  }
  switch (Number(idNivel)) {
    case 4:
      return 'PREESCOLAR';
    case 1:
      return 'BASICA_PRIMARIA';
    case 2:
      return 'BASICA_SECUNDARIA';
    case 3:
    case 5:
      return 'MEDIA';
    default:
      return 'OTRO';
  }
}

function mapBiologicalSex(raw: unknown): 'M' | 'F' | 'INTERSEX' | 'UNSPECIFIED' {
  const s = cleanStr(raw)?.toUpperCase();
  if (s === 'M' || s === 'MASCULINO') return 'M';
  if (s === 'F' || s === 'FEMENINO') return 'F';
  return 'UNSPECIFIED';
}

function parseSafeDate(raw: unknown, fallbackIso: string): Date {
  if (!raw) return new Date(fallbackIso);
  if (raw instanceof Date) {
    if (!Number.isNaN(raw.getTime())) {
      const y = raw.getUTCFullYear();
      if (y >= 1940 && y <= 2035) return raw;
    }
    return new Date(fallbackIso);
  }
  const s = String(raw).trim();
  if (!s || s.startsWith('0000-00-00')) return new Date(fallbackIso);
  const d = new Date(s.includes('T') ? s : `${s}T12:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return new Date(fallbackIso);
  const y = d.getUTCFullYear();
  if (y < 1940 || y > 2035) return new Date(fallbackIso);
  return d;
}

function isValidEmail(raw: string | null): boolean {
  if (!raw) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw);
}

const QUAL_BY_NATIONAL: Record<string, { code: string; label: string }> = {
  SUPERIOR: { code: 'SUPERIOR', label: 'Alcanzado con Excelencia' },
  ALTO: { code: 'ALTO', label: 'Alcanzado' },
  BASICO: { code: 'BASICO', label: 'En Proceso' },
  BAJO: { code: 'BAJO', label: 'Requiere Apoyo' },
};

async function bulkInsert(
  conn: mysql.Connection,
  dbName: string,
  table: string,
  columns: string[],
  rows: unknown[][],
  chunkSize = 1500,
  ignoreDuplicates = false,
): Promise<number> {
  if (rows.length === 0) return 0;
  const colList = columns.map((c) => `\`${c}\``).join(', ');
  const prefix = ignoreDuplicates ? 'INSERT IGNORE INTO' : 'INSERT INTO';
  let inserted = 0;

  await conn.query('START TRANSACTION');
  try {
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => `(${columns.map(() => '?').join(',')})`).join(',');
      const flatValues: unknown[] = [];
      for (const row of chunk) {
        for (const cell of row) {
          flatValues.push(cell);
        }
      }
      await conn.query(`${prefix} \`${dbName}\`.\`${table}\` (${colList}) VALUES ${placeholders}`, flatValues);
      inserted += chunk.length;
    }
    await conn.query('COMMIT');
  } catch (err) {
    await conn.query('ROLLBACK');
    throw err;
  }
  return inserted;
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const args = parseCliArgs(process.argv.slice(2));
  const sourceDb = args['source-db'];
  const slug = args.slug;
  if (!sourceDb || !slug) {
    console.error(
      'Uso: tsx scripts/import-avacol-tenant.ts --source-db=avacol_pioxii --slug=pioxii [--all-years | --years=2025,2026,2027] [--grading-profile=PERFORMANCE_ONLY] [--use-informe-final=true] [--copy-admin-password-from=db_cincod_demo]',
    );
    process.exit(1);
  }

  const targetDb = `db_cincod_${slug.replace(/-/g, '_')}`;
  const dbHost = process.env.DB_HOST || 'localhost';
  const dbPort = Number(process.env.DB_PORT || 3306);
  const dbUser = process.env.DB_USER || 'root';
  const dbPassword = process.env.DB_PASSWORD || '';
  const importAttendance = args['import-attendance'] !== 'false';
  const copyPwdFromDb = args['copy-admin-password-from'] || 'db_cincod_demo';
  const allYearsFlag = args['all-years'] === 'true' || args.years?.toLowerCase() === 'all';

  const conn = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    multipleStatements: false,
  });

  const masterPrisma = new MasterPrismaClient();
  const tenantDbUrl = `mysql://${encodeURIComponent(dbUser)}:${encodeURIComponent(dbPassword)}@${dbHost}:${dbPort}/${targetDb}`;
  const tenantPrisma = new TenantPrismaClient({ datasources: { db: { url: tenantDbUrl } } });

  try {
    console.log(`\n[import-avacol] Origen: ${sourceDb}  --->  Destino: ${targetDb} (slug: ${slug})`);

    // 1. Verificar tenant en db_cincod
    const tenant = await masterPrisma.tenant.findUnique({ where: { slug } });
    if (!tenant) {
      throw new Error(
        `El tenant "${slug}" no existe en db_cincod.ten_colegios. Ejecuta primero pnpm run tenant:provision -- --slug=${slug} ...`,
      );
    }

    // 2. Leer configuración e institución de origen
    const [[inst]]: any = await conn.query(`SELECT * FROM \`${sourceDb}\`.sg_institucion LIMIT 1`);
    const [[cfg]]: any = await conn.query(`SELECT * FROM \`${sourceDb}\`.sg_configuracion LIMIT 1`);
    if (!inst || !cfg) {
      throw new Error(`No se encontró sg_institucion / sg_configuracion en ${sourceDb}`);
    }

    const [[dptoRow]]: any = await conn.query(
      `SELECT nom_dpto FROM \`${sourceDb}\`.sg_departamento WHERE id_dpto = ? LIMIT 1`,
      [inst.id_dpto],
    );
    const [[mpioRow]]: any = await conn.query(
      `SELECT nom_mpio FROM \`${sourceDb}\`.sg_municipio WHERE id_mpio = ? LIMIT 1`,
      [inst.id_mpio],
    );
    const deptName = cleanStr(dptoRow?.nom_dpto, 120) || 'PUTUMAYO';
    const cityName = cleanStr(mpioRow?.nom_mpio, 120) || 'MOCOA';

    let gradingProfile: GradingProfileCode = 'PERFORMANCE_ONLY';
    if (
      args['grading-profile'] === 'PARTIAL_SIMPLE' ||
      args['grading-profile'] === 'PERFORMANCE_ONLY' ||
      args['grading-profile'] === 'INTEGRAL_5D'
    ) {
      gradingProfile = args['grading-profile'];
    } else if (Number(cfg.id_tipocalificacion) === 1) {
      gradingProfile = 'PARTIAL_SIMPLE';
    } else if (Number(cfg.id_tipocalificacion) >= 3) {
      gradingProfile = 'INTEGRAL_5D';
    }

    const useInformeFinal =
      args['use-informe-final'] !== undefined
        ? args['use-informe-final'] === 'true'
        : Number(cfg.id_promocion) === 2 || cfg.informe_final === 'Y';

    const repruebaAsig = Math.max(1, Number(cfg.reprueba_asig) || 1);
    const promotionRuleType = useInformeFinal
      ? repruebaAsig <= 1
        ? 'INFORME_FINAL_SOLO'
        : 'INFORME_FINAL_Y_ASIGNATURAS'
      : repruebaAsig <= 1
        ? 'PROMEDIO_SOLO'
        : 'PROMEDIO_Y_ASIGNATURAS';

    const decimalPlaces = Math.max(0, Math.min(2, Number(cfg.nro_decimales ?? 1)));
    const maxAbsencePercent = clamp(Number(cfg.faltas_reprueba) || 25, 1, 100);
    const enableBehavior = cfg.convivencia !== 'N';
    const enableAttendance = cfg.asistencia !== 'N';
    const enableYearEndRecovery = cfg.recup_finanio === 'Y';

    console.log(
      `[import-avacol] Perfil 5D: ${gradingProfile} | Informe Final: ${useInformeFinal ? 'SI' : 'NO'} (${promotionRuleType}) | Decimales: ${decimalPlaces} | Max Faltas: ${maxAbsencePercent}%`,
    );

    // 3. Seleccionar años lectivos a importar
    const [allAnios]: any = await conn.query(
      `SELECT id_anio, nom_anio, fecha_matinicial, dias_lectivos, estado FROM \`${sourceDb}\`.sg_anio ORDER BY CAST(nom_anio AS UNSIGNED) ASC`,
    );
    let selectedAnios: any[];
    if (allYearsFlag) {
      selectedAnios = allAnios;
    } else if (args.years) {
      const wanted = new Set(
        args.years
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
      selectedAnios = allAnios.filter((a: any) => wanted.has(String(a.nom_anio).trim()));
    } else {
      selectedAnios = allAnios.slice(-3);
    }
    if (selectedAnios.length === 0) {
      throw new Error(`No se encontraron años lectivos coincidentes en ${sourceDb}.sg_anio`);
    }
    const selectedAnioIds = selectedAnios.map((a: any) => Number(a.id_anio));
    console.log(
      `[import-avacol] Años seleccionados (${selectedAnios.length}): ${selectedAnios[0].nom_anio}..${selectedAnios[selectedAnios.length - 1].nom_anio}`,
    );

    // 4. Actualizar perfil y capacidades en db_cincod.ten_colegios + habilitar módulos
    const officialName = cleanStr(inst.nom_institucion, 200) || tenant.name;
    const shortName = cleanStr(inst.abreviatura, 80) || officialName.slice(0, 80);
    await masterPrisma.tenant.update({
      where: { id: tenant.id },
      data: {
        name: officialName,
        contactEmail: cleanStr(inst.email, 255) || tenant.contactEmail,
        gradingProfile,
        allowAttendance: enableAttendance,
        allowBehaviorModule: enableBehavior,
        allowPiarAdjustments: true,
        allowQualitativeLevels: true,
        allowLessonPlans: true,
        allowOnlineAssessments: true,
        status: 'ACTIVE',
      },
    });

    const globalModules = await masterPrisma.globalModule.findMany();
    for (const mod of globalModules) {
      await masterPrisma.tenantModuleEntitlement.upsert({
        where: { tenantId_moduleId: { tenantId: tenant.id, moduleId: mod.id } },
        update: { isAllowed: true },
        create: { tenantId: tenant.id, moduleId: mod.id, isAllowed: true },
      });
      await tenantPrisma.tenantModule.upsert({
        where: { moduleCode: mod.code },
        update: { isEnabled: true },
        create: { moduleCode: mod.code, name: mod.name, isEnabled: true },
      });
    }

    // 5. Preservar usuario SCHOOL_ADMIN y copiar contraseña si existe en db_cincod_demo
    const roleMap = await syncTenantDefaultRbac(tenantPrisma);
    const adminUser =
      (await tenantPrisma.user.findUnique({ where: { email: 'jjburgose@gmail.com' } })) ??
      (await tenantPrisma.user.findFirst({ orderBy: { createdAt: 'asc' } }));

    let copiedPwdHash: string | null = null;
    if (copyPwdFromDb) {
      try {
        const [[demoAdmin]]: any = await conn.query(
          `SELECT password_hash FROM \`${copyPwdFromDb}\`.seg_usuarios WHERE email = 'jjburgose@gmail.com' LIMIT 1`,
        );
        if (demoAdmin?.password_hash) {
          copiedPwdHash = String(demoAdmin.password_hash);
        }
      } catch {
        // Opcional
      }
    }
    if (adminUser && copiedPwdHash && !adminUser.passwordHash) {
      await tenantPrisma.user.update({
        where: { id: adminUser.id },
        data: { passwordHash: copiedPwdHash },
      });
    }

    // 6. Limpiar tablas académicas/evaluativas/estudiantiles del tenant destino (TRUNCATE rápido)
    console.log(`[import-avacol] Limpiando datos académicos/evaluativos previos en ${targetDb}...`);
    const tablesToClear = [
      'asi_asistencias',
      'eva_convivencia_periodo',
      'eva_notas_desempenos',
      'eva_ajustes_piar_periodo',
      'eva_actividad_desempenos',
      'eva_entregas_actividades',
      'eva_notas_actividades',
      'eva_evaluacion_respuestas',
      'eva_evaluacion_intentos',
      'eva_evaluacion_preguntas',
      'eva_evaluaciones_linea',
      'eva_banco_preguntas',
      'eva_planeacion_revisiones',
      'eva_planeacion_actividad_desempenos',
      'eva_planeacion_actividades',
      'eva_planeacion_desempenos',
      'eva_planeaciones',
      'eva_actividades',
      'eva_desempenos_aprendizaje',
      'eva_logros',
      'eva_calificaciones_periodo',
      'eva_calificaciones_finales',
      'eva_periodos',
      'eva_siee_niveles',
      'eva_componentes_5d',
      'eva_esquemas_componentes',
      'eva_desempenos_5d',
      'eva_escalas_5d',
      'est_matricula_requisitos',
      'est_perfiles_simpade',
      'est_matriculas',
      'est_estudiante_acudientes',
      'est_acudientes',
      'est_estudiantes',
      'aca_asignacion_coordinadores',
      'aca_carga_docente',
      'aca_mallas_curriculares',
      'aca_grupos',
      'aca_catalogo_grupos',
      'aca_docentes',
      'aca_asignaturas',
      'aca_areas',
      'aca_grados',
      'aca_jornadas',
      'aca_sedes',
      'aca_anios_lectivos',
    ];
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const tbl of tablesToClear) {
        await conn.query(`TRUNCATE TABLE \`${targetDb}\`.\`${tbl}\``);
      }
      if (adminUser) {
        await conn.query(`DELETE FROM \`${targetDb}\`.seg_usuario_roles WHERE user_id <> ?`, [adminUser.id]);
        await conn.query(`DELETE FROM \`${targetDb}\`.seg_usuarios WHERE id <> ?`, [adminUser.id]);
      }
    } finally {
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    }

    // 7. Extraer / reutilizar logo PNG de sg_configuracion.logo
    let logoFileId: string | null = null;
    const logoHtml = cfg.logo ? Buffer.from(cfg.logo).toString('utf8') : '';
    const logoMatch = logoHtml.match(/data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)/i);
    if (logoMatch) {
      const ext = logoMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : logoMatch[1].toLowerCase();
      const mime = `image/${logoMatch[1].toLowerCase() === 'jpg' ? 'jpeg' : logoMatch[1].toLowerCase()}`;
      const imgBuffer = Buffer.from(logoMatch[2].replace(/\s+/g, ''), 'base64');
      if (imgBuffer.length > 100) {
        const sha256 = crypto.createHash('sha256').update(imgBuffer).digest('hex');
        const existingLogo = await tenantPrisma.storedFile.findFirst({
          where: { sha256Checksum: sha256, deletedAt: null },
        });
        if (existingLogo) {
          logoFileId = existingLogo.id;
          console.log(`[import-avacol] Escudo institucional reutilizado -> ${existingLogo.storageKey}`);
        } else {
          const storageRoot = path.resolve(process.cwd(), process.env.STORAGE_ROOT || './storage/tenants');
          const fileUuid = crypto.randomUUID();
          const storageKey = `${slug}/branding/${fileUuid}.${ext}`;
          const fullPath = path.join(storageRoot, storageKey);
          fs.mkdirSync(path.dirname(fullPath), { recursive: true });
          fs.writeFileSync(fullPath, imgBuffer);
          const stored = await tenantPrisma.storedFile.create({
            data: {
              storageKey,
              originalFilename: `escudo-${slug}.${ext}`,
              declaredMime: mime,
              detectedMime: mime,
              sizeBytes: imgBuffer.length,
              sha256Checksum: sha256,
              visibility: 'PUBLIC',
              uploadedById: adminUser?.id ?? null,
            },
          });
          logoFileId = stored.id;
          console.log(`[import-avacol] Escudo institucional extraído (${imgBuffer.length} bytes) -> ${storageKey}`);
        }
      }
    }

    // 8. Años lectivos (aca_anios_lectivos) y escala histórica por año
    const yearIdByAvacolAnio = new Map<number, string>();
    const yearCodeByAvacolAnio = new Map<number, number>();
    const yearStatusByAvacolAnio = new Map<number, 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO'>();
    const activeAnioIds: number[] = [];
    const now = new Date();

    for (const a of selectedAnios) {
      const idAnio = Number(a.id_anio);
      const yearCode = Number.parseInt(String(a.nom_anio).trim(), 10);
      const rawEstado = String(a.estado || '').trim().toUpperCase();
      const status: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO' =
        rawEstado === 'ACTIVO' || rawEstado === 'VIGENTE'
          ? 'VIGENTE'
          : rawEstado === 'INSCRIPCION'
            ? 'INSCRIPCION'
            : 'FINALIZADO';
      const id = crypto.randomUUID();
      await tenantPrisma.academicYear.create({
        data: {
          id,
          yearCode,
          name: `Año Lectivo ${yearCode}`,
          startsAt: new Date(`${yearCode}-01-15T05:00:00.000Z`),
          endsAt: new Date(`${yearCode}-12-15T23:59:59.000Z`),
          status,
          isCurrent: status === 'VIGENTE',
          isClosed: status === 'FINALIZADO',
        },
      });
      yearIdByAvacolAnio.set(idAnio, id);
      yearCodeByAvacolAnio.set(idAnio, yearCode);
      yearStatusByAvacolAnio.set(idAnio, status);
      if (status === 'VIGENTE' || status === 'INSCRIPCION') {
        activeAnioIds.push(idAnio);
      }
    }

    // Mapa id_aniolectivo -> { idAnio, idSede } y lista de id_aniolectivo por id_anio
    const [alRows]: any = await conn.query(
      `SELECT id_aniolectivo, id_anio, id_sede, estado FROM \`${sourceDb}\`.sg_aniolectivo WHERE id_anio IN (${selectedAnioIds.join(',')})`,
    );
    const alInfoById = new Map<number, { idAnio: number; idSede: number; estado: string }>();
    const alIdsByAnio = new Map<number, number[]>();
    for (const al of alRows) {
      const idAl = Number(al.id_aniolectivo);
      const idAnio = Number(al.id_anio);
      alInfoById.set(idAl, { idAnio, idSede: Number(al.id_sede), estado: String(al.estado || '') });
      if (!alIdsByAnio.has(idAnio)) alIdsByAnio.set(idAnio, []);
      alIdsByAnio.get(idAnio)!.push(idAl);
    }
    const selectedAlIds = alRows.map((al: any) => Number(al.id_aniolectivo));

    // Detectar qué años históricos usaron escala 1–10 (id_escalaestado = 1)
    const [scaleByAnioRows]: any = await conn.query(`
      SELECT al.id_anio, MIN(sg.id_escalaestado) AS min_esc
      FROM \`${sourceDb}\`.sg_sedegrado sg
      JOIN \`${sourceDb}\`.sg_aniolectivo al ON al.id_aniolectivo = sg.id_aniolectivo
      WHERE al.id_anio IN (${selectedAnioIds.join(',')})
      GROUP BY al.id_anio
    `);
    const isTenScaleByAnio = new Map<number, boolean>();
    for (const r of scaleByAnioRows) {
      isTenScaleByAnio.set(Number(r.id_anio), Number(r.min_esc) === 1);
    }

    // 9. Sedes (aca_sedes)
    const [sedeRows]: any = await conn.query(`SELECT * FROM \`${sourceDb}\`.sg_sede ORDER BY id_sede ASC`);
    const campusIdByAvacolSede = new Map<number, string>();
    let firstActiveCampusSet = false;
    for (const s of sedeRows) {
      const isActive = String(s.estado || '').toUpperCase() === 'Y';
      const isMain = !firstActiveCampusSet && isActive;
      if (isMain) firstActiveCampusSet = true;
      const id = crypto.randomUUID();
      await tenantPrisma.campus.create({
        data: {
          id,
          code: `SEDE-${String(s.id_sede).padStart(2, '0')}`,
          name: cleanStr(s.nom_sede, 150) || `Sede ${s.id_sede}`,
          daneCampusCode: cleanStr(s.codigo_dane, 32),
          simatConsecutive: cleanStr(s.consecutivo, 20),
          address: cleanStr([s.direccion, s.barrio_vereda].filter(Boolean).join(', '), 255),
          cityName,
          departmentName: deptName,
          divipolaMunicipality: cleanStr(s.id_mpio, 10) || cleanStr(inst.id_mpio, 10),
          zoneType: Number(s.id_zona) === 2 ? 'RURAL' : 'URBANA',
          phone: cleanStr(s.telefono, 40),
          email: cleanStr(s.email, 255),
          isMain,
          isActive,
        },
      });
      campusIdByAvacolSede.set(Number(s.id_sede), id);
    }

    // 10. Jornadas (aca_jornadas)
    const [jornadaRows]: any = await conn.query(`SELECT * FROM \`${sourceDb}\`.sg_jornada ORDER BY id_jornada ASC`);
    const shiftIdByAvacolJornada = new Map<number, string>();
    const SHIFT_CODE_MAP: Record<string, string> = {
      '1': 'UNICA',
      '2': 'MANANA',
      '3': 'TARDE',
      '4': 'NOCTURNA',
      '5': 'FIN_DE_SEMANA',
    };
    for (const j of jornadaRows) {
      const simatCode = cleanStr(j.codigo, 16) || String(j.id_jornada);
      if (simatCode === '9') continue;
      const code = SHIFT_CODE_MAP[simatCode] || `JOR_${j.id_jornada}`;
      const id = crypto.randomUUID();
      await tenantPrisma.shift.create({
        data: {
          id,
          code,
          name: cleanStr(j.nom_jornada, 80) || code,
          simatCode,
          isActive: String(j.estado || '').toUpperCase() === 'Y',
        },
      });
      shiftIdByAvacolJornada.set(Number(j.id_jornada), id);
    }

    // 11. Grados (aca_grados) — marcar activos los usados en años VIGENTE/INSCRIPCION (y todos disponibles para histórico)
    const activeAlIds = activeAnioIds.flatMap((idA) => alIdsByAnio.get(idA) ?? []);
    const activeGradoFilterAls = activeAlIds.length > 0 ? activeAlIds : selectedAlIds;
    const [activeGradoRows]: any = await conn.query(
      `SELECT DISTINCT id_grado FROM \`${sourceDb}\`.sg_sedegrado WHERE id_aniolectivo IN (${activeGradoFilterAls.join(',')})`,
    );
    const activeGradoIds = new Set<number>(activeGradoRows.map((r: any) => Number(r.id_grado)));
    const [allUsedGradoRows]: any = await conn.query(
      `SELECT DISTINCT id_grado FROM \`${sourceDb}\`.sg_sedegrado WHERE id_aniolectivo IN (${selectedAlIds.join(',')})`,
    );
    const allUsedGradoIds = new Set<number>(allUsedGradoRows.map((r: any) => Number(r.id_grado)));

    const [gradoRows]: any = await conn.query(
      `SELECT * FROM \`${sourceDb}\`.sg_grado ORDER BY CAST(codigo AS SIGNED) ASC, id_grado ASC`,
    );
    const gradeIdByAvacolGrado = new Map<number, string>();
    const gradeLevelEnumById = new Map<string, string>();
    const usedGradeCodes = new Set<string>();

    for (const g of gradoRows) {
      const idGrado = Number(g.id_grado);
      const rawCode = cleanStr(g.codigo, 16) || String(idGrado);
      let code = `G${rawCode}`;
      if (usedGradeCodes.has(code)) code = `G${rawCode}_${idGrado}`;
      usedGradeCodes.add(code);
      const eduLevel = mapEducationLevel(Number(g.id_nivel), rawCode);
      const sortOrder = Number.isFinite(Number.parseInt(rawCode, 10))
        ? Number.parseInt(rawCode, 10)
        : 50 + idGrado;
      const id = crypto.randomUUID();
      await tenantPrisma.gradeLevel.create({
        data: {
          id,
          code,
          name: cleanStr(g.nom_grado, 100) || `Grado ${rawCode}`,
          simatGradeCode: rawCode,
          educationLevel: eduLevel,
          sortOrder,
          isActive: activeGradoIds.has(idGrado),
        },
      });
      gradeIdByAvacolGrado.set(idGrado, id);
      gradeLevelEnumById.set(id, eduLevel);
    }

    // 12. Catálogo de grupos (aca_catalogo_grupos)
    const [grupoRows]: any = await conn.query(`SELECT * FROM \`${sourceDb}\`.sg_grupo ORDER BY id_grupo ASC`);
    const avacolGrupoById = new Map<number, { code: string; name: string | null }>();
    for (let i = 0; i < grupoRows.length; i += 1) {
      const g = grupoRows[i];
      const code = cleanStr(g.codigo, 32) || String(g.id_grupo).padStart(2, '0');
      const name = cleanStr(g.nom_grupo, 80);
      avacolGrupoById.set(Number(g.id_grupo), { code, name });
      await tenantPrisma.groupCatalog.upsert({
        where: { code },
        update: { name, sortOrder: i + 1, isActive: true },
        create: { code, name, sortOrder: i + 1, isActive: true },
      });
    }

    // 13. Áreas (aca_areas) y Asignaturas (aca_asignaturas)
    const [areaRows]: any = await conn.query(`SELECT * FROM \`${sourceDb}\`.sg_area ORDER BY id_area ASC`);
    const [asigRows]: any = await conn.query(
      `SELECT * FROM \`${sourceDb}\`.sg_asignatura ORDER BY orden ASC, id_asignatura ASC`,
    );
    const areaIdByAvacolArea = new Map<number, string>();
    const usedAreaCodes = new Set<string>();
    for (let i = 0; i < areaRows.length; i += 1) {
      const ar = areaRows[i];
      let code = cleanStr(ar.codigo, 32) || `AREA_${ar.id_area}`;
      if (usedAreaCodes.has(code)) code = `${code}_${ar.id_area}`;
      usedAreaCodes.add(code);
      const id = crypto.randomUUID();
      await tenantPrisma.area.create({
        data: {
          id,
          code,
          name: cleanStr(ar.descripcion, 140) || `Área ${ar.id_area}`,
          isMandatory: true,
          sortOrder: i + 1,
        },
      });
      areaIdByAvacolArea.set(Number(ar.id_area), id);
    }

    const subjectIdByAvacolAsig = new Map<number, string>();
    const subjectAreaBySubjectId = new Map<string, string>();
    const usedSubjCodes = new Set<string>();
    for (const asig of asigRows) {
      const areaId = areaIdByAvacolArea.get(Number(asig.id_area));
      if (!areaId) continue;
      let code = (cleanStr(asig.codigo, 32) || `ASIG_${asig.id_asignatura}`).toUpperCase();
      if (usedSubjCodes.has(code)) code = `${code}_${asig.id_asignatura}`;
      usedSubjCodes.add(code);
      const id = crypto.randomUUID();
      await tenantPrisma.subject.create({
        data: {
          id,
          areaId,
          code,
          name: cleanStr(asig.descripcion, 140) || code,
          isActive: String(asig.estado || '').toUpperCase() === 'Y',
        },
      });
      subjectIdByAvacolAsig.set(Number(asig.id_asignatura), id);
      subjectAreaBySubjectId.set(id, areaId);
    }

    // 14. Staff, Rector, Coordinadores, Secretarios, Orientadores y Docentes (todos los referenciados en los años seleccionados)
    const [staffRows]: any = await conn.query(`
      SELECT DISTINCT adm.*
      FROM \`${sourceDb}\`.sg_administrativos adm
      WHERE adm.estado = 'Y'
         OR adm.id_usuario = ?
         OR adm.id_usuario IN (
           SELECT DISTINCT sg.id_director FROM \`${sourceDb}\`.sg_sedegrado sg
           WHERE sg.id_aniolectivo IN (${selectedAlIds.join(',')}) AND sg.id_director IS NOT NULL AND sg.id_director > 0
         )
         OR adm.id_usuario IN (
           SELECT DISTINCT ca.id_docente FROM \`${sourceDb}\`.sg_cargaacademica ca
           JOIN \`${sourceDb}\`.sg_sedegrado sg ON sg.id_sedegrado = ca.id_sedegrado
           WHERE sg.id_aniolectivo IN (${selectedAlIds.join(',')})
         )
         OR adm.id_usuario IN (
           SELECT DISTINCT c.id_usuario FROM \`${sourceDb}\`.sg_coordinadores c
           WHERE c.id_aniolectivo IN (${selectedAlIds.join(',')})
         )
      ORDER BY adm.id_usuario ASC
    `, [Number(cfg.id_rector) || 0]);

    const [secGroupLinks]: any = await conn.query(`SELECT login, group_id FROM \`${sourceDb}\`.sec_users_groups`);
    const secGroupsByLogin = new Map<string, Set<number>>();
    for (const l of secGroupLinks) {
      const key = String(l.login || '').trim();
      if (!key) continue;
      if (!secGroupsByLogin.has(key)) secGroupsByLogin.set(key, new Set());
      secGroupsByLogin.get(key)!.add(Number(l.group_id));
    }

    const [coordUserIdsRows]: any = await conn.query(
      `SELECT DISTINCT id_usuario FROM \`${sourceDb}\`.sg_coordinadores WHERE id_aniolectivo IN (${selectedAlIds.join(',')})`,
    );
    const coordAvacolIds = new Set<number>(coordUserIdsRows.map((r: any) => Number(r.id_usuario)));

    const [teacherRefRows]: any = await conn.query(`
      SELECT DISTINCT ca.id_docente AS uid
      FROM \`${sourceDb}\`.sg_cargaacademica ca
      JOIN \`${sourceDb}\`.sg_sedegrado sg ON sg.id_sedegrado = ca.id_sedegrado
      WHERE sg.id_aniolectivo IN (${selectedAlIds.join(',')})
      UNION
      SELECT DISTINCT sg.id_director AS uid
      FROM \`${sourceDb}\`.sg_sedegrado sg
      WHERE sg.id_aniolectivo IN (${selectedAlIds.join(',')}) AND sg.id_director IS NOT NULL AND sg.id_director > 0
    `);
    const teacherRefAvacolIds = new Set<number>(teacherRefRows.map((r: any) => Number(r.uid)));

    const usedEmails = new Set<string>();
    if (adminUser?.email) usedEmails.add(adminUser.email.toLowerCase());

    const userIdByAvacolStaff = new Map<number, string>();
    const teacherProfileIdByAvacolStaff = new Map<number, string>();
    let rectorUserId: string | null = null;
    let rectorFullName: string | null = null;
    let secretaryUserId: string | null = null;
    let secretaryFullName: string | null = null;
    const usedEmpCodes = new Set<string>();

    const staffUserInsertRows: unknown[][] = [];
    const staffUserRoleInsertRows: unknown[][] = [];
    const teacherInsertRows: unknown[][] = [];

    for (const adm of staffRows) {
      const avId = Number(adm.id_usuario);
      const docNum = cleanStr(adm.identificacion, 40) || String(avId);
      const docType = mapDocumentType(adm.id_tipodocumento);
      const firstName = cleanStr([adm.nombre1, adm.nombre2].filter(Boolean).join(' '), 100) || 'Personal';
      const lastName = cleanStr([adm.apellido1, adm.apellido2].filter(Boolean).join(' '), 100) || `${avId}`;

      const candEmails = [cleanStr(adm.email_inst, 255), cleanStr(adm.email_pers, 255)]
        .map((e) => (e ? e.toLowerCase() : null))
        .filter((e): e is string => isValidEmail(e));
      let email = candEmails.find((e) => !usedEmails.has(e)) ?? null;
      if (!email) {
        const safeDoc = docNum.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || String(avId);
        email = `staff.${safeDoc}.${avId}@${slug}.cincod.edu.co`;
      }
      usedEmails.add(email.toLowerCase());

      const isActive = String(adm.estado || '').toUpperCase() === 'Y';
      const userId = crypto.randomUUID();
      userIdByAvacolStaff.set(avId, userId);

      staffUserInsertRows.push([
        userId,
        email,
        null,
        firstName,
        lastName,
        cleanStr(adm.telefono1 || adm.telefono2, 40),
        docType,
        docNum,
        isActive ? 'ACTIVE' : 'SUSPENDED',
        now,
        now,
        now,
      ]);

      const grpSet = secGroupsByLogin.get(docNum) ?? new Set<number>();
      const assignedRoles = new Set<string>();

      if (avId === Number(cfg.id_rector)) {
        assignedRoles.add('RECTOR');
        rectorUserId = userId;
        rectorFullName = `${firstName} ${lastName}`.trim();
      }
      if (grpSet.has(5) || coordAvacolIds.has(avId)) assignedRoles.add('ACADEMIC_COORDINATOR');
      if (grpSet.has(7) || grpSet.has(15)) {
        assignedRoles.add('SECRETARY');
        if (!secretaryUserId && isActive) {
          secretaryUserId = userId;
          secretaryFullName = `${firstName} ${lastName}`.trim();
        }
      }
      if (grpSet.has(9) || grpSet.has(10)) assignedRoles.add('COUNSELOR');
      const isTeacher = grpSet.has(3) || grpSet.has(4) || teacherRefAvacolIds.has(avId);
      if (isTeacher) assignedRoles.add('TEACHER');
      if (assignedRoles.size === 0) assignedRoles.add('TEACHER');

      for (const rCode of assignedRoles) {
        const roleId = roleMap.get(rCode);
        if (!roleId) continue;
        staffUserRoleInsertRows.push([crypto.randomUUID(), userId, roleId, null, now]);
      }

      if (isTeacher || teacherRefAvacolIds.has(avId)) {
        let empCode = docNum;
        if (usedEmpCodes.has(empCode)) empCode = `${docNum}-${avId}`;
        usedEmpCodes.add(empCode);
        const tpId = crypto.randomUUID();
        teacherProfileIdByAvacolStaff.set(avId, tpId);
        teacherInsertRows.push([
          tpId,
          userId,
          empCode,
          cleanStr(adm.titulo_profesion, 160),
          null,
          isActive ? 1 : 0,
          now,
          now,
        ]);
      }
    }

    await bulkInsert(
      conn,
      targetDb,
      'seg_usuarios',
      [
        'id',
        'email',
        'password_hash',
        'first_name',
        'last_name',
        'phone',
        'document_type',
        'document_number',
        'status',
        'email_verified_at',
        'created_at',
        'updated_at',
      ],
      staffUserInsertRows,
      500,
    );
    await bulkInsert(
      conn,
      targetDb,
      'seg_usuario_roles',
      ['id', 'user_id', 'role_id', 'campus_id', 'created_at'],
      staffUserRoleInsertRows,
      500,
    );
    await bulkInsert(
      conn,
      targetDb,
      'aca_docentes',
      ['id', 'user_id', 'employee_code', 'specialty', 'scaling_grade', 'is_active', 'created_at', 'updated_at'],
      teacherInsertRows,
      500,
    );
    console.log(
      `[import-avacol] Personal importado: ${userIdByAvacolStaff.size} usuarios (${teacherProfileIdByAvacolStaff.size} docentes, Rector: ${rectorFullName ?? 'N/A'})`,
    );

    // 15. Actualizar cfg_colegio
    const icfesRaw = cleanStr(inst.codigo_icfes) || '';
    const icfesNums = icfesRaw.match(/\d{5,}/g);
    const icfesCode = icfesNums ? icfesNums.join(' / ').slice(0, 32) : cleanStr(icfesRaw, 32);

    const existingSchoolCfg = await tenantPrisma.schoolConfig.findFirst();
    const prevRules =
      existingSchoolCfg?.normativeRulesJson && typeof existingSchoolCfg.normativeRulesJson === 'object'
        ? (existingSchoolCfg.normativeRulesJson as Record<string, unknown>)
        : {};
    const normativeRulesJson = {
      ...prevRules,
      decreto1290_2009: true,
      ley115_1994: true,
      decreto1421_2017_piar: true,
      ley1620_2013_convivencia: true,
      ley1581_2012_habeas_data: true,
      simatInteroperability: true,
      simpadeInteroperability: true,
      requireDaneOptional: false,
      enforceGroupCapacity: false,
      requirePrimaryGuardianOnEnrollment: false,
      allowDirectEnrollmentWithoutInscription: true,
      requireGroupOnInscription: false,
      defaultGroupCapacity: 40,
      allowGuardianContactAutoUpdateOnApproval: true,
      attendanceAlertThreshold: 3,
      attendanceHighRiskAbsences: 5,
      attendanceMinRatePct: Math.max(50, 100 - maxAbsencePercent),
      closedPeriodJustificationMinLength: 15,
      autoSyncAttendanceToGradebook: true,
      enrollmentCodePrefix: 'MAT',
      inscriptionCodePrefix: 'INS',
      promotionRuleType,
      promotionFailSubjectsThreshold: repruebaAsig,
      promotionFailAreasThreshold: repruebaAsig,
      promotionRequireGeneralAverage: false,
      reportsPerPage: 5,
      showPublicEnrollmentLookup: true,
      maxAbsencePercent,
      academicPeriodsPerYear: 4,
      enableBehaviorGrading: enableBehavior,
      allowStaffSelfSignatureManagement: true,
      periodClosingAlertDays: 5,
      defaultRecoveryWindowDays: 7,
      enablePeriodRecovery: true,
      periodRecoveryRule: 'CAP_AT_MIN_PASSING',
      showRecoveryBadgeOnReport: true,
      enableYearEndRecovery,
      allowTeacherComponentOverride: false,
      lessonPlanApprovalMode: 'COORDINATOR_REVIEW',
      annualExamMode: 'DISABLED',
      annualExamWeightPct: 0,
    };

    const websiteRaw = cleanStr(inst.web, 255);
    const websiteUrl = websiteRaw
      ? /^https?:\/\//i.test(websiteRaw)
        ? websiteRaw
        : `https://${websiteRaw}`
      : null;

    if (existingSchoolCfg) {
      await tenantPrisma.schoolConfig.update({
        where: { id: existingSchoolCfg.id },
        data: {
          officialName,
          shortName,
          slogan: cleanStr(inst.lema, 255),
          daneCode: cleanStr(inst.codigo_dane, 32),
          nit: cleanStr(inst.nit, 32),
          approvalResolution: cleanStr(inst.decreto_aprobacion || inst.resolucion, 255),
          icfesCode,
          normativePresetCode: 'COLOMBIA_MEN',
          normativeRulesJson,
          calendarType: 'CALENDAR_A',
          currencyCode: 'COP',
          timezone: 'America/Bogota',
          locale: 'es-CO',
          ...(logoFileId ? { logoFileId } : {}),
          rectorUserId,
          rectorName: rectorFullName,
          secretaryUserId,
          secretaryName: secretaryFullName,
          address: cleanStr([inst.direccion, inst.barrio_vereda].filter(Boolean).join(', '), 255),
          cityName,
          departmentName: deptName,
          countryCode: 'CO',
          phone: cleanStr(inst.telefono, 40),
          publicEmail: cleanStr(inst.email, 255),
          websiteUrl,
        },
      });
    }

    // 16. Grupos académicos (aca_grupos) en bloque
    const [sgRows]: any = await conn.query(
      `SELECT * FROM \`${sourceDb}\`.sg_sedegrado WHERE id_aniolectivo IN (${selectedAlIds.join(',')}) ORDER BY id_sedegrado ASC`,
    );
    const groupIdByAvacolSedegrado = new Map<number, string>();
    const groupMetaById = new Map<
      string,
      { academicYearId: string; gradeLevelId: string; educationLevel: string; idAnio: number }
    >();
    const groupIdByCompositeKey = new Map<string, string>();
    const groupInsertRows: unknown[][] = [];

    for (const sg of sgRows) {
      const al = alInfoById.get(Number(sg.id_aniolectivo));
      if (!al) continue;
      const academicYearId = yearIdByAvacolAnio.get(al.idAnio);
      const campusId = campusIdByAvacolSede.get(al.idSede);
      const shiftId = shiftIdByAvacolJornada.get(Number(sg.id_jornada));
      const gradeLevelId = gradeIdByAvacolGrado.get(Number(sg.id_grado));
      const grpCat = avacolGrupoById.get(Number(sg.id_grupo));
      if (!academicYearId || !campusId || !shiftId || !gradeLevelId || !grpCat) continue;

      const compKey = `${academicYearId}|${campusId}|${shiftId}|${gradeLevelId}|${grpCat.code}`;
      let groupId = groupIdByCompositeKey.get(compKey);
      if (!groupId) {
        groupId = crypto.randomUUID();
        const homeroomTeacherId = sg.id_director
          ? teacherProfileIdByAvacolStaff.get(Number(sg.id_director)) ?? null
          : null;
        groupInsertRows.push([
          groupId,
          academicYearId,
          campusId,
          shiftId,
          gradeLevelId,
          grpCat.code,
          grpCat.name,
          homeroomTeacherId,
          40,
          0,
          1,
          now,
          now,
        ]);
        groupIdByCompositeKey.set(compKey, groupId);
        groupMetaById.set(groupId, {
          academicYearId,
          gradeLevelId,
          educationLevel: gradeLevelEnumById.get(gradeLevelId) ?? 'OTRO',
          idAnio: al.idAnio,
        });
      }
      groupIdByAvacolSedegrado.set(Number(sg.id_sedegrado), groupId);
    }
    await bulkInsert(
      conn,
      targetDb,
      'aca_grupos',
      [
        'id',
        'academic_year_id',
        'campus_id',
        'shift_id',
        'grade_level_id',
        'code',
        'name',
        'homeroom_teacher_id',
        'max_capacity',
        'enrolled_count',
        'is_active',
        'created_at',
        'updated_at',
      ],
      groupInsertRows,
      1000,
    );
    console.log(`[import-avacol] Grupos académicos importados: ${groupMetaById.size}`);

    // 17. Coordinadores anuales (aca_asignacion_coordinadores)
    const [coordAssignRows]: any = await conn.query(`
      SELECT c.id_usuario, cg.id_sedegrado
      FROM \`${sourceDb}\`.sg_coordinadorgrado cg
      JOIN \`${sourceDb}\`.sg_coordinadores c ON c.id_coordinador = cg.id_coordinador
      WHERE c.id_aniolectivo IN (${selectedAlIds.join(',')})
    `);
    const coordRowsToInsert: unknown[][] = [];
    const seenCoordGroup = new Set<string>();
    for (const r of coordAssignRows) {
      const groupId = groupIdByAvacolSedegrado.get(Number(r.id_sedegrado));
      const userId = userIdByAvacolStaff.get(Number(r.id_usuario));
      if (!groupId || !userId || seenCoordGroup.has(groupId)) continue;
      const meta = groupMetaById.get(groupId)!;
      seenCoordGroup.add(groupId);
      coordRowsToInsert.push([
        crypto.randomUUID(),
        meta.academicYearId,
        groupId,
        userId,
        'ACADEMIC',
        1,
        null,
        now,
        now,
      ]);
    }
    await bulkInsert(
      conn,
      targetDb,
      'aca_asignacion_coordinadores',
      [
        'id',
        'academic_year_id',
        'academic_group_id',
        'user_id',
        'coordinator_type',
        'is_active',
        'notes',
        'created_at',
        'updated_at',
      ],
      coordRowsToInsert,
      1000,
    );
    console.log(`[import-avacol] Asignaciones de coordinadores: ${coordRowsToInsert.length}`);

    // 18. Carga docente (aca_carga_docente)
    const [cargaRows]: any = await conn.query(`
      SELECT ca.id_sedegrado, ca.id_docente, da.id_asignatura, MAX(COALESCE(pa.ihs, da.horas_diarias, 1)) AS ihs
      FROM \`${sourceDb}\`.sg_cargaacademica ca
      JOIN \`${sourceDb}\`.sg_docenteasignatura da ON da.id_cargaacademica = ca.id_cargaacademica
      LEFT JOIN \`${sourceDb}\`.sg_pensumasignatura pa ON pa.id_pensumasignatura = da.id_pensumasignatura
      JOIN \`${sourceDb}\`.sg_sedegrado sg ON sg.id_sedegrado = ca.id_sedegrado
      WHERE sg.id_aniolectivo IN (${selectedAlIds.join(',')})
      GROUP BY ca.id_sedegrado, ca.id_docente, da.id_asignatura
    `);
    const seenCarga = new Set<string>();
    const teacherAssignIdByGroupSubject = new Map<string, string>();
    const cargaRowsToInsert: unknown[][] = [];
    const observedYearGradeSubjects = new Map<string, number>();

    for (const r of cargaRows) {
      const groupId = groupIdByAvacolSedegrado.get(Number(r.id_sedegrado));
      const teacherId = teacherProfileIdByAvacolStaff.get(Number(r.id_docente));
      const subjectId = subjectIdByAvacolAsig.get(Number(r.id_asignatura));
      if (!groupId || !teacherId || !subjectId) continue;
      const key = `${groupId}|${subjectId}|${teacherId}`;
      if (seenCarga.has(key)) continue;
      seenCarga.add(key);

      const id = crypto.randomUUID();
      const weeklyHours = Math.max(1, Number(r.ihs) || 1);
      cargaRowsToInsert.push([id, teacherId, groupId, subjectId, weeklyHours, 1, now, now]);
      if (!teacherAssignIdByGroupSubject.has(`${groupId}|${subjectId}`)) {
        teacherAssignIdByGroupSubject.set(`${groupId}|${subjectId}`, id);
      }

      const gMeta = groupMetaById.get(groupId)!;
      const ygsKey = `${gMeta.academicYearId}|${gMeta.gradeLevelId}|${subjectId}`;
      observedYearGradeSubjects.set(ygsKey, Math.max(observedYearGradeSubjects.get(ygsKey) || 0, weeklyHours));
    }
    await bulkInsert(
      conn,
      targetDb,
      'aca_carga_docente',
      ['id', 'teacher_id', 'academic_group_id', 'subject_id', 'weekly_hours', 'is_active', 'created_at', 'updated_at'],
      cargaRowsToInsert,
      1500,
    );
    console.log(`[import-avacol] Cargas docentes importadas: ${cargaRowsToInsert.length}`);

    // 19. Malla curricular (aca_mallas_curriculares)
    const [pensumRows]: any = await conn.query(`
      SELECT p.id_grado, pa.id_asignatura, MAX(COALESCE(pa.ihs, 1)) AS ihs
      FROM \`${sourceDb}\`.sg_pensum p
      JOIN \`${sourceDb}\`.sg_planestudios pe ON pe.id_planestudios = p.id_planestudios
      JOIN \`${sourceDb}\`.sg_pensumasignatura pa ON pa.id_pensum = p.id_pensum
      WHERE pe.estado = 'Y' AND p.estado = 'Y'
      GROUP BY p.id_grado, pa.id_asignatura
    `);
    const [boletinSubjRows]: any = await conn.query(`
      SELECT DISTINCT al.id_anio, b.id_grado, b.id_asignatura
      FROM \`${sourceDb}\`.sg_boletin b
      JOIN \`${sourceDb}\`.sg_aniolectivo al ON al.id_aniolectivo = b.id_aniolectivo
      WHERE b.id_aniolectivo IN (${selectedAlIds.join(',')})
    `);

    const curriculumMap = new Map<string, { yearId: string; gradeId: string; subjectId: string; hours: number }>();
    for (const a of selectedAnios) {
      const yearId = yearIdByAvacolAnio.get(Number(a.id_anio))!;
      for (const pr of pensumRows) {
        const gradeId = gradeIdByAvacolGrado.get(Number(pr.id_grado));
        const subjectId = subjectIdByAvacolAsig.get(Number(pr.id_asignatura));
        if (!gradeId || !subjectId || !allUsedGradoIds.has(Number(pr.id_grado))) continue;
        const key = `${yearId}|${gradeId}|${subjectId}`;
        curriculumMap.set(key, { yearId, gradeId, subjectId, hours: Math.max(1, Number(pr.ihs) || 1) });
      }
    }
    for (const [k, hours] of observedYearGradeSubjects.entries()) {
      const [yearId, gradeId, subjectId] = k.split('|');
      if (!curriculumMap.has(k)) {
        curriculumMap.set(k, { yearId, gradeId, subjectId, hours });
      }
    }
    for (const br of boletinSubjRows) {
      const yearId = yearIdByAvacolAnio.get(Number(br.id_anio));
      const gradeId = gradeIdByAvacolGrado.get(Number(br.id_grado));
      const subjectId = subjectIdByAvacolAsig.get(Number(br.id_asignatura));
      if (!yearId || !gradeId || !subjectId) continue;
      const k = `${yearId}|${gradeId}|${subjectId}`;
      if (!curriculumMap.has(k)) {
        curriculumMap.set(k, { yearId, gradeId, subjectId, hours: 1 });
      }
    }

    const areaGroupBuckets = new Map<string, Array<{ yearId: string; gradeId: string; subjectId: string; hours: number }>>();
    for (const item of curriculumMap.values()) {
      const areaId = subjectAreaBySubjectId.get(item.subjectId) || 'OTHER';
      const bk = `${item.yearId}|${item.gradeId}|${areaId}`;
      if (!areaGroupBuckets.has(bk)) areaGroupBuckets.set(bk, []);
      areaGroupBuckets.get(bk)!.push(item);
    }

    const currRowsToInsert: unknown[][] = [];
    for (const items of areaGroupBuckets.values()) {
      const count = items.length;
      const basePct = Math.floor((100 / count) * 100) / 100;
      items.forEach((it, idx) => {
        const pct = idx === count - 1 ? Number((100 - basePct * (count - 1)).toFixed(2)) : basePct;
        currRowsToInsert.push([
          crypto.randomUUID(),
          it.yearId,
          it.gradeId,
          it.subjectId,
          it.hours,
          pct,
          1,
          now,
          now,
        ]);
      });
    }
    await bulkInsert(
      conn,
      targetDb,
      'aca_mallas_curriculares',
      [
        'id',
        'academic_year_id',
        'grade_level_id',
        'subject_id',
        'weekly_hours',
        'area_weight_pct',
        'is_required',
        'created_at',
        'updated_at',
      ],
      currRowsToInsert,
      1500,
    );
    console.log(`[import-avacol] Mallas curriculares importadas: ${currRowsToInsert.length}`);

    // 20. Escala 5D (eva_escalas_5d + eva_desempenos_5d + eva_siee_niveles)
    const [escalaRows]: any = await conn.query(`
      SELECT ei.vi, ei.vf, ei.id_escalanacional, en.valor
      FROM \`${sourceDb}\`.sg_escalainstitucion ei
      JOIN \`${sourceDb}\`.sg_escalaestado ee ON ee.id_escalaestado = ei.id_escalaestado
      JOIN \`${sourceDb}\`.sg_escalanacional en ON en.id_escalanacional = ei.id_escalanacional
      WHERE ee.estado = 'Y'
      ORDER BY ei.vi ASC
    `);
    const scaleMin = escalaRows.length > 0 ? Number(escalaRows[0].vi) : 1.0;
    const scaleMax = escalaRows.length > 0 ? Number(escalaRows[escalaRows.length - 1].vf) : 5.0;
    const basicoRow = escalaRows.find((r: any) => Number(r.id_escalanacional) === 2);
    const passingScore = basicoRow ? Number(basicoRow.vi) : 3.0;

    const scaleId = crypto.randomUUID();
    await tenantPrisma.gradingScaleConfig.create({
      data: {
        id: scaleId,
        academicYearId: null,
        name: `Escala Institucional 5D — ${shortName} (${scaleMin.toFixed(1)} – ${scaleMax.toFixed(1)})`,
        minScore: scaleMin,
        maxScore: scaleMax,
        passingScore,
        decimalPlaces,
        roundingMode: 'HALF_UP',
        evaluationModel: gradingProfile === 'PERFORMANCE_ONLY' ? 'ACHIEVEMENT_INDICATORS' : 'WEIGHTED_COMPONENTS',
        periodsCount: 4,
        maxAbsencePercent,
        allowPartialWeights: false,
        allowTeacherComponentOverride: false,
        annualExamMode: 'DISABLED',
        annualExamWeightPct: 0,
        enableBehaviorGrading: enableBehavior,
        enablePeriodRecovery: true,
        periodRecoveryRule: 'CAP_AT_MIN_PASSING',
        showRecoveryBadgeOnReport: true,
        enableYearEndRecovery,
        maxFailedAreasToPromote: repruebaAsig,
        isActive: true,
      },
    });

    const LEVEL_META: Record<
      number,
      { code: string; label: string; isPassing: boolean; color: string; sortOrder: number; national: 'BAJO' | 'BASICO' | 'ALTO' | 'SUPERIOR' }
    > = {
      1: { code: 'BAJO', label: 'Bajo', isPassing: false, color: '#DC2626', sortOrder: 4, national: 'BAJO' },
      2: { code: 'BASICO', label: 'Básico', isPassing: true, color: '#D97706', sortOrder: 3, national: 'BASICO' },
      3: { code: 'ALTO', label: 'Alto', isPassing: true, color: '#2563EB', sortOrder: 2, national: 'ALTO' },
      4: { code: 'SUPERIOR', label: 'Superior', isPassing: true, color: '#16A34A', sortOrder: 1, national: 'SUPERIOR' },
    };

    const perfLevelByNationalId = new Map<
      number,
      { id: string; code: string; national: 'BAJO' | 'BASICO' | 'ALTO' | 'SUPERIOR'; min: number; max: number; isPassing: boolean }
    >();
    const perfLevelsArr: Array<{
      id: string;
      code: string;
      national: 'BAJO' | 'BASICO' | 'ALTO' | 'SUPERIOR';
      min: number;
      max: number;
      isPassing: boolean;
    }> = [];

    const sourceLevels =
      escalaRows.length === 4
        ? escalaRows
        : [
            { id_escalanacional: 1, vi: 1.0, vf: 2.9 },
            { id_escalanacional: 2, vi: 3.0, vf: 3.9 },
            { id_escalanacional: 3, vi: 4.0, vf: 4.5 },
            { id_escalanacional: 4, vi: 4.6, vf: 5.0 },
          ];

    for (const row of sourceLevels) {
      const natId = Number(row.id_escalanacional);
      const meta = LEVEL_META[natId];
      if (!meta) continue;
      const lvlId = crypto.randomUUID();
      const minV = Number(row.vi);
      const maxV = Number(row.vf);
      await tenantPrisma.performanceLevel.create({
        data: {
          id: lvlId,
          scaleConfigId: scaleId,
          nationalLevel: meta.national,
          code: meta.code,
          label: meta.label,
          minScore: minV,
          maxScore: maxV,
          isPassing: meta.isPassing,
          badgeColorHex: meta.color,
          sortOrder: meta.sortOrder,
        },
      });
      const entry = { id: lvlId, code: meta.code, national: meta.national, min: minV, max: maxV, isPassing: meta.isPassing };
      perfLevelByNationalId.set(natId, entry);
      perfLevelsArr.push(entry);
    }

    function resolveLevel(score: number) {
      const clamped = clamp(round1(score), scaleMin, scaleMax);
      for (const lvl of perfLevelsArr) {
        if (clamped >= lvl.min - 1e-6 && clamped <= lvl.max + 1e-6) return lvl;
      }
      let best = perfLevelsArr[0];
      let bestDist = Infinity;
      for (const lvl of perfLevelsArr) {
        const d = clamped < lvl.min ? lvl.min - clamped : clamped > lvl.max ? clamped - lvl.max : 0;
        if (d < bestDist) {
          bestDist = d;
          best = lvl;
        }
      }
      return best;
    }

    await syncTenantGradingPhase5A(tenantPrisma);
    await syncTenantGradingPhase5B(tenantPrisma);
    await syncTenantGradingPhase5C(tenantPrisma);

    // 21. Periodos académicos (eva_periodos)
    const [peRows]: any = await conn.query(`
      SELECT pe.*, p.descripcion, p.codigo
      FROM \`${sourceDb}\`.sg_periodoescolar pe
      JOIN \`${sourceDb}\`.sg_periodo p ON p.id_periodo = pe.id_periodo
      WHERE pe.id_anio IN (${selectedAnioIds.join(',')})
      ORDER BY pe.id_anio ASC, pe.id_periodo ASC
    `);
    const periodIdByAvacolPe = new Map<number, string>();
    const periodIdByYearAndNum = new Map<string, { id: string; status: 'UPCOMING' | 'OPEN' | 'CLOSED' }>();
    const periodMetaByAvacolPe = new Map<number, { periodId: string; yearId: string; periodNumber: number; idAnio: number }>();
    const peIdsByAnio = new Map<number, number[]>();

    for (const pe of peRows) {
      const idAnio = Number(pe.id_anio);
      const yearId = yearIdByAvacolAnio.get(idAnio);
      const yearCode = yearCodeByAvacolAnio.get(idAnio);
      const yearStatus = yearStatusByAvacolAnio.get(idAnio);
      const pNum = Number(pe.id_periodo);
      if (!yearId || !yearCode || pNum < 1 || pNum > 4) continue;

      const defaultStarts = [
        `${yearCode}-01-20T05:00:00.000Z`,
        `${yearCode}-04-10T05:00:00.000Z`,
        `${yearCode}-07-08T05:00:00.000Z`,
        `${yearCode}-09-18T05:00:00.000Z`,
      ];
      const defaultEnds = [
        `${yearCode}-04-09T23:59:59.000Z`,
        `${yearCode}-06-25T23:59:59.000Z`,
        `${yearCode}-09-17T23:59:59.000Z`,
        `${yearCode}-12-10T23:59:59.000Z`,
      ];

      const startsAt = parseSafeDate(pe.duracion_ini || pe.f_inicio, defaultStarts[pNum - 1]);
      const endsAt = parseSafeDate(pe.duracion_fin || pe.f_fin, defaultEnds[pNum - 1]);
      let opensAt = parseSafeDate(pe.f_inicio || pe.duracion_ini, defaultStarts[pNum - 1]);
      let closesAt = parseSafeDate(pe.f_fin || pe.duracion_fin, defaultEnds[pNum - 1]);

      let status: 'UPCOMING' | 'OPEN' | 'CLOSED' = 'CLOSED';
      if (yearStatus === 'FINALIZADO') {
        status = 'CLOSED';
      } else if (yearStatus === 'INSCRIPCION') {
        status = 'UPCOMING';
      } else if (pNum < 4) {
        status = 'CLOSED';
      } else {
        status = 'OPEN';
        if (now < opensAt) opensAt = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        if (now > closesAt) closesAt = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);
      }

      const id = crypto.randomUUID();
      await tenantPrisma.academicPeriod.create({
        data: {
          id,
          academicYearId: yearId,
          periodNumber: pNum,
          code: `P${pNum}`,
          name: cleanStr(pe.descripcion, 80) || `Periodo ${pNum}`,
          weightPct: Number(pe.porcentaje) > 0 ? Number(pe.porcentaje) : 25.0,
          startsAt,
          endsAt,
          gradeEntryOpensAt: opensAt,
          gradeEntryClosesAt: closesAt,
          recoveryOpensAt: pe.recup_inicio ? parseSafeDate(pe.recup_inicio, opensAt.toISOString()) : opensAt,
          recoveryClosesAt: pe.recup_fin
            ? parseSafeDate(pe.recup_fin, new Date(closesAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString())
            : new Date(closesAt.getTime() + 7 * 24 * 60 * 60 * 1000),
          status,
          closedAt: status === 'CLOSED' ? endsAt : null,
        },
      });
      const idPe = Number(pe.id_periodoescolar);
      periodIdByAvacolPe.set(idPe, id);
      periodIdByYearAndNum.set(`${yearId}|${pNum}`, { id, status });
      periodMetaByAvacolPe.set(idPe, { periodId: id, yearId, periodNumber: pNum, idAnio });
      if (!peIdsByAnio.has(idAnio)) peIdsByAnio.set(idAnio, []);
      peIdsByAnio.get(idAnio)!.push(idPe);
    }
    console.log(`[import-avacol] Periodos académicos importados: ${periodIdByAvacolPe.size}`);

    // 22. Catálogos de apoyo para estudiantes
    const toLookupMap = async (tbl: string, idCol: string, descCol: string) => {
      const [rows]: any = await conn.query(`SELECT \`${idCol}\` AS k, \`${descCol}\` AS v FROM \`${sourceDb}\`.\`${tbl}\``);
      const map = new Map<string, string>();
      for (const r of rows) {
        const val = cleanStr(r.v);
        if (val) map.set(String(r.k), val);
      }
      return map;
    };
    const [epsMap, rhMap, etniaMap, discMap, parentescoMap, resguardoMap] = await Promise.all([
      toLookupMap('sg_eps', 'id_eps', 'nombre'),
      toLookupMap('sg_gruposanguineo', 'id_gruposanguineo', 'descripcion'),
      toLookupMap('sg_grupoetnico', 'id_grupoetnico', 'descripcion'),
      toLookupMap('sg_discapacidades', 'id_discapacidad', 'descripcion'),
      toLookupMap('sg_parentesco', 'id_parentesco', 'descripcion'),
      toLookupMap('sg_resguardoindigena', 'id_resguardoindigena', 'descripcion'),
    ]);

    // 23. Matrículas en origen (deduplicadas por (id_usuario, id_anio))
    const [matWithBoletinRows]: any = await conn.query(`
      SELECT DISTINCT id_matricula
      FROM \`${sourceDb}\`.sg_boletin
      WHERE id_aniolectivo IN (${selectedAlIds.join(',')})
        AND (nota1 > 0 OR nota2 > 0 OR nota3 > 0 OR nota4 > 0 OR nota_definitiva > 0 OR informe_final > 0)
    `);
    const matHasGradesSet = new Set<number>(matWithBoletinRows.map((r: any) => Number(r.id_matricula)));

    const [rawMatRows]: any = await conn.query(`
      SELECT m.id_matricula, m.date_insert, m.fecha_matricula, m.id_usuario, m.id_aniolectivo,
             m.id_jornada, m.id_grado, m.id_grupo, m.id_estadomatricula, m.observacion,
             m.est_nuevo, m.est_repitente, m.fecha_movimiento
      FROM \`${sourceDb}\`.sg_matricula m
      WHERE m.id_aniolectivo IN (${selectedAlIds.join(',')})
      ORDER BY m.id_matricula ASC
    `);

    const winningMatByStudentAnio = new Map<string, any>();
    const allMatToWinningMat = new Map<number, number>();
    const allMatsByStudentAnio = new Map<string, any[]>();

    for (const m of rawMatRows) {
      const al = alInfoById.get(Number(m.id_aniolectivo));
      if (!al) continue;
      const key = `${m.id_usuario}|${al.idAnio}`;
      if (!allMatsByStudentAnio.has(key)) allMatsByStudentAnio.set(key, []);
      allMatsByStudentAnio.get(key)!.push(m);
    }

    for (const [key, list] of allMatsByStudentAnio.entries()) {
      list.sort((a, b) => {
        const aHas = matHasGradesSet.has(Number(a.id_matricula)) ? 1 : 0;
        const bHas = matHasGradesSet.has(Number(b.id_matricula)) ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        const aRank = enrollmentStatusRank(mapEnrollmentStatus(a.id_estadomatricula));
        const bRank = enrollmentStatusRank(mapEnrollmentStatus(b.id_estadomatricula));
        if (bRank !== aRank) return bRank - aRank;
        return Number(b.id_matricula) - Number(a.id_matricula);
      });
      const winner = list[0];
      winningMatByStudentAnio.set(key, winner);
      for (const m of list) {
        allMatToWinningMat.set(Number(m.id_matricula), Number(winner.id_matricula));
      }
    }
    allMatsByStudentAnio.clear();
    matHasGradesSet.clear();

    const winningMats = Array.from(winningMatByStudentAnio.values());
    winningMatByStudentAnio.clear();

    // 24. Estudiantes (est_estudiantes) vía JOIN SQL sin IN gigante
    const [stuRows]: any = await conn.query(`
      SELECT u.*
      FROM \`${sourceDb}\`.sg_usuarios u
      WHERE EXISTS (
        SELECT 1 FROM \`${sourceDb}\`.sg_matricula m
        WHERE m.id_usuario = u.id_usuario
          AND m.id_aniolectivo IN (${selectedAlIds.join(',')})
      )
      ORDER BY u.id_usuario ASC
    `);
    const studentIdByAvacolUser = new Map<number, string>();
    const seenStudentDocKey = new Set<string>();
    const stuInsertRows: unknown[][] = [];

    for (const u of stuRows) {
      const avUid = Number(u.id_usuario);
      const docType = mapDocumentType(u.id_tipodocumento);
      let docNum = cleanStr(u.identificacion, 40) || `DOC-${avUid}`;
      let docKey = `${docType}|${docNum}`;
      if (seenStudentDocKey.has(docKey)) {
        docNum = `${docNum}-${avUid}`.slice(0, 40);
        docKey = `${docType}|${docNum}`;
      }
      seenStudentDocKey.add(docKey);

      const firstName = cleanStr(u.nombre1, 100) || 'Estudiante';
      const middleName = cleanStr(u.nombre2, 100);
      const lastName = cleanStr(u.apellido1, 100) || `${avUid}`;
      const secondLastName = cleanStr(u.apellido2, 100);
      const birthDate = parseSafeDate(u.f_nacimiento, '2012-01-01T12:00:00.000Z');
      const sex = mapBiologicalSex(u.id_sexo);
      const epsName = u.id_eps ? epsMap.get(String(u.id_eps)) ?? null : null;
      const rawRh = u.id_gruposanguineo ? rhMap.get(String(u.id_gruposanguineo)) ?? null : null;
      const bloodType = rawRh && !/NO|APLICA|NING/i.test(rawRh) ? rawRh.slice(0, 8) : null;
      const rawEtnia = u.id_grupoetnico ? etniaMap.get(String(u.id_grupoetnico)) ?? null : null;
      const ethnicGroup = rawEtnia && !/NO APLICA|NINGUN/i.test(rawEtnia) ? rawEtnia.slice(0, 80) : null;
      const rawResguardo = u.id_resguardoindigena ? resguardoMap.get(String(u.id_resguardoindigena)) ?? null : null;
      const indigenousReserve = rawResguardo && !/NO APLICA|NINGUN/i.test(rawResguardo) ? rawResguardo.slice(0, 120) : null;
      const rawDisc = u.id_discapacidad ? discMap.get(String(u.id_discapacidad)) ?? null : null;
      const disabilityType = rawDisc && !/NO APLICA|NINGUN|SIN DISC/i.test(rawDisc) ? rawDisc.slice(0, 120) : null;
      const hasPiar = Boolean(disabilityType);
      const conflictVictim = Boolean(
        u.id_victimaconflicto &&
          Number(u.id_victimaconflicto) !== 99 &&
          Number(u.id_victimaconflicto) !== 0 &&
          Number(u.id_victimaconflicto) !== 1,
      );
      const stratumNum =
        u.id_estratosocial && Number(u.id_estratosocial) >= 1 && Number(u.id_estratosocial) <= 6
          ? Number(u.id_estratosocial)
          : null;

      const stuId = crypto.randomUUID();
      studentIdByAvacolUser.set(avUid, stuId);

      stuInsertRows.push([
        stuId,
        null,
        `PIO-${avUid}`,
        docType,
        docNum,
        cleanStr(u.id_dptoexp, 10),
        cleanStr(u.id_mpioexp, 10),
        firstName,
        middleName,
        lastName,
        secondLastName,
        birthDate,
        sex,
        'CO',
        cleanStr(u.id_mpionac, 10),
        cleanStr(u.direccion, 255),
        cleanStr(u.id_mpioresidencia, 10),
        Number(u.id_zona) === 2 ? 'RURAL' : 'URBANA',
        stratumNum,
        cleanStr(u.id_gruposisben, 16),
        epsName ? epsName.slice(0, 120) : null,
        bloodType,
        ethnicGroup,
        indigenousReserve,
        disabilityType,
        null,
        conflictVictim ? 1 : 0,
        hasPiar ? 1 : 0,
        now,
        now,
      ]);
    }
    await bulkInsert(
      conn,
      targetDb,
      'est_estudiantes',
      [
        'id',
        'user_id',
        'student_code',
        'document_type',
        'document_number',
        'exp_department_code',
        'exp_municipality_code',
        'first_name',
        'middle_name',
        'last_name',
        'second_last_name',
        'birth_date',
        'biological_sex',
        'birth_country_code',
        'birth_divipola_code',
        'residence_address',
        'residence_divipola',
        'residence_zone',
        'stratum',
        'sisben_group',
        'eps_name',
        'blood_type',
        'ethnic_group',
        'indigenous_reserve',
        'disability_type',
        'exceptional_ability',
        'conflict_victim',
        'has_piar',
        'created_at',
        'updated_at',
      ],
      stuInsertRows,
      1000,
    );
    console.log(`[import-avacol] Estudiantes importados: ${stuInsertRows.length}`);
    stuInsertRows.length = 0;

    // 25. Acudientes (est_acudientes + est_estudiante_acudientes) vía EXISTS SQL
    const [acuLinkRows]: any = await conn.query(`
      SELECT ac.id_estudiante, ac.id_acudiente, ac.id_parentesco, ac.principal,
             u.id_tipodocumento, u.identificacion, u.nombre1, u.nombre2, u.apellido1, u.apellido2,
             u.email_pers, u.email_inst, u.telefono1, u.telefono2, u.direccion
      FROM \`${sourceDb}\`.sg_acudientes ac
      JOIN \`${sourceDb}\`.sg_usuarios u ON u.id_usuario = ac.id_acudiente
      WHERE EXISTS (
        SELECT 1 FROM \`${sourceDb}\`.sg_matricula m
        WHERE m.id_usuario = ac.id_estudiante
          AND m.id_aniolectivo IN (${selectedAlIds.join(',')})
      )
      ORDER BY ac.id_estudiante ASC, (ac.principal IN ('Y','SI','1')) DESC, ac.id_acudientes ASC
    `);

    const guardianIdByDocKey = new Map<string, string>();
    const guardianInsertRows: unknown[][] = [];
    const stuGuardInsertRows: unknown[][] = [];
    const seenStuGuardPair = new Set<string>();
    const studentHasPrimaryGuardian = new Set<string>();

    for (const r of acuLinkRows) {
      const studentId = studentIdByAvacolUser.get(Number(r.id_estudiante));
      if (!studentId) continue;

      const docType = mapDocumentType(r.id_tipodocumento);
      const docNum = cleanStr(r.identificacion, 40) || `ACU-${r.id_acudiente}`;
      const docKey = `${docType}|${docNum}`;

      let guardianId = guardianIdByDocKey.get(docKey);
      if (!guardianId) {
        guardianId = crypto.randomUUID();
        guardianIdByDocKey.set(docKey, guardianId);
        const firstName = cleanStr([r.nombre1, r.nombre2].filter(Boolean).join(' '), 100) || 'Acudiente';
        const lastName = cleanStr([r.apellido1, r.apellido2].filter(Boolean).join(' '), 100) || `${r.id_acudiente}`;
        const rawEmail = cleanStr(r.email_pers || r.email_inst, 255)?.toLowerCase() ?? null;
        guardianInsertRows.push([
          guardianId,
          null,
          docType,
          docNum,
          firstName,
          lastName,
          isValidEmail(rawEmail) ? rawEmail : null,
          cleanStr(r.telefono1 || r.telefono2, 40),
          cleanStr(r.direccion, 255),
          null,
          null,
          now,
          now,
        ]);
      }

      const pairKey = `${studentId}|${guardianId}`;
      if (seenStuGuardPair.has(pairKey)) continue;
      seenStuGuardPair.add(pairKey);

      const isPrimary = !studentHasPrimaryGuardian.has(studentId);
      if (isPrimary) studentHasPrimaryGuardian.add(studentId);

      const rel = parentescoMap.get(String(r.id_parentesco)) || 'ACUDIENTE';
      stuGuardInsertRows.push([
        crypto.randomUUID(),
        studentId,
        guardianId,
        rel.slice(0, 64),
        isPrimary ? 1 : 0,
        isPrimary ? 1 : 0,
        1,
      ]);
    }

    await bulkInsert(
      conn,
      targetDb,
      'est_acudientes',
      [
        'id',
        'user_id',
        'document_type',
        'document_number',
        'first_name',
        'last_name',
        'email',
        'phone',
        'address',
        'education_level',
        'occupation',
        'created_at',
        'updated_at',
      ],
      guardianInsertRows,
      1000,
    );
    await bulkInsert(
      conn,
      targetDb,
      'est_estudiante_acudientes',
      ['id', 'student_id', 'guardian_id', 'relationship', 'is_primary_guardian', 'is_financial_payer', 'can_pick_up'],
      stuGuardInsertRows,
      1500,
    );
    console.log(
      `[import-avacol] Acudientes importados: ${guardianInsertRows.length} (vínculos: ${stuGuardInsertRows.length})`,
    );
    guardianInsertRows.length = 0;
    stuGuardInsertRows.length = 0;
    seenStuGuardPair.clear();
    studentHasPrimaryGuardian.clear();
    guardianIdByDocKey.clear();

    // 26. Matrículas (est_matriculas) ordenadas por año para enlazar previous_enrollment_id
    winningMats.sort((a, b) => {
      const aY = yearCodeByAvacolAnio.get(alInfoById.get(Number(a.id_aniolectivo))?.idAnio ?? 0) ?? 0;
      const bY = yearCodeByAvacolAnio.get(alInfoById.get(Number(b.id_aniolectivo))?.idAnio ?? 0) ?? 0;
      return aY - bY || Number(a.id_matricula) - Number(b.id_matricula);
    });

    const enrollmentIdByAvacolMat = new Map<number, string>();
    const enrollmentMetaById = new Map<
      string,
      { academicYearId: string; academicGroupId: string; gradeLevelId: string; educationLevel: string }
    >();
    const lastEnrollmentByStudentId = new Map<string, string>();
    const enrolledSeatCountByGroup = new Map<string, number>();
    const enrollInsertRows: unknown[][] = [];

    for (const m of winningMats) {
      const al = alInfoById.get(Number(m.id_aniolectivo));
      if (!al) continue;
      const academicYearId = yearIdByAvacolAnio.get(al.idAnio);
      const yearCode = yearCodeByAvacolAnio.get(al.idAnio);
      const studentId = studentIdByAvacolUser.get(Number(m.id_usuario));
      const campusId = campusIdByAvacolSede.get(al.idSede);
      const shiftId = shiftIdByAvacolJornada.get(Number(m.id_jornada));
      const gradeLevelId = gradeIdByAvacolGrado.get(Number(m.id_grado));
      const grpCat = avacolGrupoById.get(Number(m.id_grupo));
      if (!academicYearId || !yearCode || !studentId || !campusId || !shiftId || !gradeLevelId || !grpCat) {
        continue;
      }

      const compKey = `${academicYearId}|${campusId}|${shiftId}|${gradeLevelId}|${grpCat.code}`;
      let academicGroupId = groupIdByCompositeKey.get(compKey);
      if (!academicGroupId) {
        academicGroupId = crypto.randomUUID();
        await tenantPrisma.academicGroup.create({
          data: {
            id: academicGroupId,
            academicYearId,
            campusId,
            shiftId,
            gradeLevelId,
            code: grpCat.code,
            name: grpCat.name,
            maxCapacity: 40,
            enrolledCount: 0,
            isActive: true,
          },
        });
        groupIdByCompositeKey.set(compKey, academicGroupId);
        groupMetaById.set(academicGroupId, {
          academicYearId,
          gradeLevelId,
          educationLevel: gradeLevelEnumById.get(gradeLevelId) ?? 'OTRO',
          idAnio: al.idAnio,
        });
      }

      const status = mapEnrollmentStatus(m.id_estadomatricula);
      const prevEnrId = lastEnrollmentByStudentId.get(studentId) ?? null;
      const isRepeating =
        String(m.est_repitente || '').toUpperCase() === 'SI' ||
        String(m.est_repitente || '').toUpperCase() === 'Y';
      const isNew =
        String(m.est_nuevo || '').toUpperCase() === 'SI' ||
        String(m.est_nuevo || '').toUpperCase() === 'Y';
      const originType = prevEnrId
        ? isRepeating
          ? 'REPEAT'
          : 'PROMOTION'
        : isNew
          ? 'NEW_ADMISSION'
          : 'PROMOTION';

      const enrId = crypto.randomUUID();
      const prefix = status === 'INSCRITO' ? 'INS' : 'MAT';
      const enrollmentCode = `${prefix}-${yearCode}-${m.id_matricula}`;
      const enrolledAt = parseSafeDate(m.fecha_matricula || m.date_insert, `${yearCode}-01-20T12:00:00.000Z`);
      const withdrawnAt =
        status === 'RETIRADO' ? parseSafeDate(m.fecha_movimiento, `${yearCode}-06-15T12:00:00.000Z`) : null;

      enrollInsertRows.push([
        enrId,
        enrollmentCode,
        studentId,
        academicYearId,
        academicGroupId,
        status,
        originType,
        prevEnrId,
        enrolledAt,
        withdrawnAt,
        null,
        null,
        String(m.id_matricula),
        isRepeating ? 1 : 0,
        0,
        0,
        0,
        null,
        cleanStr(m.observacion),
        null,
        now,
        now,
      ]);

      enrollmentIdByAvacolMat.set(Number(m.id_matricula), enrId);
      const gMeta = groupMetaById.get(academicGroupId)!;
      enrollmentMetaById.set(enrId, {
        academicYearId,
        academicGroupId,
        gradeLevelId: gMeta.gradeLevelId,
        educationLevel: gMeta.educationLevel,
      });
      lastEnrollmentByStudentId.set(studentId, enrId);
      if (status === 'MATRICULADO') {
        enrolledSeatCountByGroup.set(academicGroupId, (enrolledSeatCountByGroup.get(academicGroupId) ?? 0) + 1);
      }
    }

    for (const [origMatId, winMatId] of allMatToWinningMat.entries()) {
      const winEnrId = enrollmentIdByAvacolMat.get(winMatId);
      if (winEnrId && !enrollmentIdByAvacolMat.has(origMatId)) {
        enrollmentIdByAvacolMat.set(origMatId, winEnrId);
      }
    }

    await bulkInsert(
      conn,
      targetDb,
      'est_matriculas',
      [
        'id',
        'enrollment_code',
        'student_id',
        'academic_year_id',
        'academic_group_id',
        'status',
        'origin_type',
        'previous_enrollment_id',
        'enrolled_at',
        'withdrawn_at',
        'withdrawal_cause_id',
        'withdrawal_notes',
        'simat_external_id',
        'is_repeating',
        'is_over_age',
        'receives_pae',
        'uses_school_transport',
        'previous_institution',
        'observations',
        'requirements_category',
        'created_at',
        'updated_at',
      ],
      enrollInsertRows,
      1500,
    );
    const totalEnrollments = enrollInsertRows.length;
    enrollInsertRows.length = 0;

    for (const [grpId, count] of enrolledSeatCountByGroup.entries()) {
      await conn.query(
        `UPDATE \`${targetDb}\`.aca_grupos SET enrolled_count = ?, max_capacity = GREATEST(max_capacity, ?) WHERE id = ?`,
        [count, count + 5, grpId],
      );
    }
    console.log(`[import-avacol] Matrículas importadas: ${totalEnrollments}`);

    // 27. Banco de Desempeños (eva_desempenos_aprendizaje)
    const allPeIds = Array.from(periodIdByAvacolPe.keys());
    const perfIdByAvacolDp = new Map<number, { id: string; isPreescolar: boolean }>();
    let totalPerfs = 0;

    if (allPeIds.length > 0) {
      const [dpRows]: any = await conn.query(`
        SELECT dp.*
        FROM \`${sourceDb}\`.sg_desempenoperiodo dp
        WHERE dp.id_periodoescolar IN (${allPeIds.join(',')})
        ORDER BY dp.id_periodoescolar ASC, dp.id_grado ASC, dp.id_asignatura ASC, COALESCE(dp.orden, 999) ASC, dp.id_desempenoperiodo ASC
      `);
      const seqByBucket = new Map<string, number>();
      const perfInsertRows: unknown[][] = [];

      for (const dp of dpRows) {
        const pMeta = periodMetaByAvacolPe.get(Number(dp.id_periodoescolar));
        const subjectId = subjectIdByAvacolAsig.get(Number(dp.id_asignatura));
        const gradeLevelId = gradeIdByAvacolGrado.get(Number(dp.id_grado));
        if (!pMeta || !subjectId || !gradeLevelId) continue;

        const bucketKey = `${pMeta.periodId}|${gradeLevelId}|${subjectId}`;
        const seq = (seqByBucket.get(bucketKey) ?? 0) + 1;
        seqByBucket.set(bucketKey, seq);

        const desc = cleanStr(dp.nom_desempeno) || `Desempeño ${seq}`;
        const title = desc.length > 175 ? `${desc.slice(0, 172)}...` : desc;
        const code = `DES-${String(seq).padStart(2, '0')}`;
        const perfId = crypto.randomUUID();
        const isPreescolar = gradeLevelEnumById.get(gradeLevelId) === 'PREESCOLAR';

        perfIdByAvacolDp.set(Number(dp.id_desempenoperiodo), { id: perfId, isPreescolar });
        perfInsertRows.push([
          perfId,
          pMeta.yearId,
          pMeta.periodId,
          subjectId,
          gradeLevelId,
          null,
          code,
          title,
          desc,
          isPreescolar ? 'DIMENSION' : 'ACADEMICO',
          null,
          0,
          null,
          seq,
          String(dp.estado || 'Y').toUpperCase() === 'Y' ? 1 : 0,
          null,
          adminUser?.id ?? null,
          now,
          now,
        ]);
      }

      totalPerfs = await bulkInsert(
        conn,
        targetDb,
        'eva_desempenos_aprendizaje',
        [
          'id',
          'academic_year_id',
          'academic_period_id',
          'subject_id',
          'grade_level_id',
          'teacher_assignment_id',
          'code',
          'title',
          'description',
          'dimension',
          'weight_pct',
          'is_piar_adapted',
          'piar_notes',
          'sort_order',
          'is_active',
          'lesson_plan_performance_id',
          'created_by_id',
          'created_at',
          'updated_at',
        ],
        perfInsertRows,
        1500,
      );
    }
    console.log(`[import-avacol] Desempeños de aprendizaje importados: ${totalPerfs}`);

    // 28-31. Procesamiento AÑO POR AÑO (bajo consumo de RAM + transacciones InnoDB rápidas)
    let grandTotalPerfScores = 0;
    let grandTotalPeriodGrades = 0;
    let grandTotalFinalGrades = 0;
    let grandTotalBehavior = 0;
    let grandTotalAttendance = 0;

    for (const a of selectedAnios) {
      const idAnio = Number(a.id_anio);
      const yearCode = yearCodeByAvacolAnio.get(idAnio)!;
      const yearAlIds = alIdsByAnio.get(idAnio) ?? [];
      const yearPeIds = peIdsByAnio.get(idAnio) ?? [];
      const isTenScale = isTenScaleByAnio.get(idAnio) === true;

      if (yearAlIds.length === 0) {
        console.log(`  [${yearCode}] Sin registros de aniolectivo — omitido.`);
        continue;
      }

      let yrPerfScores = 0;
      let yrPeriodGrades = 0;
      let yrFinalGrades = 0;
      let yrBehavior = 0;
      let yrAttendance = 0;

      // 28A. Notas por desempeño del año (eva_notas_desempenos)
      if (yearPeIds.length > 0 && perfIdByAvacolDp.size > 0) {
        const [dbRows]: any = await conn.query(`
          SELECT db.id_desempenoboletin, db.id_desempenoperiodo,
                 COALESCE(db.id_matricula, b.id_matricula) AS id_matricula,
                 db.nota, db.val_cualitativa
          FROM \`${sourceDb}\`.sg_desempenoboletin db
          JOIN \`${sourceDb}\`.sg_desempenoperiodo dp ON dp.id_desempenoperiodo = db.id_desempenoperiodo
          LEFT JOIN \`${sourceDb}\`.sg_boletin b ON b.id_boletin = db.id_boletin
          WHERE dp.id_periodoescolar IN (${yearPeIds.join(',')})
            AND db.nota > 0
          ORDER BY db.id_desempenoboletin ASC
        `);

        const dedupScores = new Map<
          string,
          { perfId: string; enrId: string; score: number; isPreescolar: boolean; obs: string | null }
        >();
        for (const r of dbRows) {
          const perfInfo = perfIdByAvacolDp.get(Number(r.id_desempenoperiodo));
          const enrId = enrollmentIdByAvacolMat.get(Number(r.id_matricula));
          if (!perfInfo || !enrId) continue;
          const score = normalizeAvacolScore(Number(r.nota), isTenScale, scaleMin, scaleMax);
          dedupScores.set(`${perfInfo.id}|${enrId}`, {
            perfId: perfInfo.id,
            enrId,
            score,
            isPreescolar: perfInfo.isPreescolar,
            obs: cleanStr(r.val_cualitativa, 500),
          });
        }

        const scoreInsertRows: unknown[][] = [];
        for (const s of dedupScores.values()) {
          const lvl = resolveLevel(s.score);
          const qual = s.isPreescolar ? QUAL_BY_NATIONAL[lvl.national] : null;
          scoreInsertRows.push([
            crypto.randomUUID(),
            s.perfId,
            s.enrId,
            s.score,
            qual ? qual.code : null,
            qual ? qual.label : null,
            lvl.id,
            0,
            null,
            s.obs,
            null,
            now,
            now,
          ]);
        }
        dedupScores.clear();

        yrPerfScores = await bulkInsert(
          conn,
          targetDb,
          'eva_notas_desempenos',
          [
            'id',
            'learning_performance_id',
            'enrollment_id',
            'numeric_score',
            'qualitative_code',
            'qualitative_label',
            'performance_level_id',
            'is_piar_adjusted',
            'piar_adjustment_note',
            'observation',
            'graded_by_id',
            'created_at',
            'updated_at',
          ],
          scoreInsertRows,
          2500,
        );
      }

      // 29A. Calificaciones de periodo + Informe Final del año desde sg_boletin
      const [boletinRows]: any = await conn.query(`
        SELECT b.id_boletin, b.id_matricula, b.id_asignatura,
               b.nota1, b.nota2, b.nota3, b.nota4,
               b.recuperacion1, b.recuperacion2, b.recuperacion3, b.recuperacion4,
               b.faltas1, b.faltas2, b.faltas3, b.faltas4,
               b.observacion1, b.observacion2, b.observacion3, b.observacion4,
               b.comp1, b.comp2, b.comp3, b.comp4,
               b.nota_definitiva, b.informe_final, b.hab_finanio, b.id_estadoasignatura, b.update_inffinal
        FROM \`${sourceDb}\`.sg_boletin b
        WHERE b.id_aniolectivo IN (${yearAlIds.join(',')})
          AND (
            b.nota1 > 0 OR b.nota2 > 0 OR b.nota3 > 0 OR b.nota4 > 0
            OR b.recuperacion1 > 0 OR b.recuperacion2 > 0 OR b.recuperacion3 > 0 OR b.recuperacion4 > 0
            OR b.faltas1 > 0 OR b.faltas2 > 0 OR b.faltas3 > 0 OR b.faltas4 > 0
            OR b.nota_definitiva > 0 OR b.informe_final > 0
          )
        ORDER BY b.id_boletin ASC
      `);

      const periodGradeDedup = new Map<string, unknown[]>();
      const finalGradeDedup = new Map<string, unknown[]>();
      const boletinBehaviorSums = new Map<string, { sum: number; count: number; groupId: string }>();
      const subjectIdByBoletinId = new Map<number, string>();

      for (const b of boletinRows) {
        const enrId = enrollmentIdByAvacolMat.get(Number(b.id_matricula));
        const subjectId = subjectIdByAvacolAsig.get(Number(b.id_asignatura));
        if (!enrId || !subjectId) continue;
        subjectIdByBoletinId.set(Number(b.id_boletin), subjectId);

        const isWinningMat = Number(b.id_matricula) === allMatToWinningMat.get(Number(b.id_matricula));
        const enrMeta = enrollmentMetaById.get(enrId);
        if (!enrMeta) continue;
        const isPreescolar = enrMeta.educationLevel === 'PREESCOLAR';
        const taId = teacherAssignIdByGroupSubject.get(`${enrMeta.academicGroupId}|${subjectId}`) ?? null;

        let periodScoreSum = 0;
        let periodScoreCnt = 0;
        let totalAbsences = 0;

        for (let pNum = 1; pNum <= 4; pNum += 1) {
          const pInfo = periodIdByYearAndNum.get(`${enrMeta.academicYearId}|${pNum}`);
          if (!pInfo) continue;

          const rawNota = Number(b[`nota${pNum}`] || 0);
          const rawRec = Number(b[`recuperacion${pNum}`] || 0);
          const rawFaltas = Math.max(0, Number(b[`faltas${pNum}`] || 0));
          const rawObs = cleanStr(b[`observacion${pNum}`]);
          const rawComp = Number(b[`comp${pNum}`] || 0);

          totalAbsences += rawFaltas;

          if (rawComp > 0) {
            const bk = `${enrId}|${pInfo.id}`;
            const cur = boletinBehaviorSums.get(bk) ?? { sum: 0, count: 0, groupId: enrMeta.academicGroupId };
            cur.sum += normalizeAvacolScore(rawComp, isTenScale, scaleMin, scaleMax);
            cur.count += 1;
            boletinBehaviorSums.set(bk, cur);
          }

          if (rawNota <= 0 && rawRec <= 0 && rawFaltas <= 0) continue;

          const numScore = rawNota > 0 ? normalizeAvacolScore(rawNota, isTenScale, scaleMin, scaleMax) : scaleMin;
          const recScore = rawRec > 0 ? normalizeAvacolScore(rawRec, isTenScale, scaleMin, scaleMax) : null;
          const isRecovered = recScore !== null && recScore > numScore;
          const finalPScore = isRecovered ? Math.max(numScore, recScore!) : numScore;
          if (rawNota > 0 || rawRec > 0) {
            periodScoreSum += finalPScore;
            periodScoreCnt += 1;
          }

          const lvl = resolveLevel(finalPScore);
          const qual = isPreescolar ? QUAL_BY_NATIONAL[lvl.national] : null;
          const pgKey = `${enrId}|${subjectId}|${pInfo.id}`;
          if (!isWinningMat && periodGradeDedup.has(pgKey)) continue;
          periodGradeDedup.set(pgKey, [
            crypto.randomUUID(),
            enrId,
            subjectId,
            pInfo.id,
            taId,
            numScore,
            recScore,
            null,
            null,
            isRecovered ? 1 : 0,
            finalPScore,
            lvl.id,
            isPreescolar ? 1 : 0,
            qual ? qual.code : null,
            qual ? qual.label : null,
            0,
            rawFaltas,
            0,
            rawObs,
            pInfo.status === 'CLOSED' ? 1 : 0,
            null,
            null,
            now,
            now,
          ]);
        }

        const rawDef = Number(b.nota_definitiva || 0);
        const rawInfNum = Number(b.informe_final || 0);
        const isValidInfCode = Number.isInteger(rawInfNum) && rawInfNum >= 1 && rawInfNum <= 4;
        const habFin = Number(b.hab_finanio || 0);

        if (rawDef > 0 || rawInfNum > 0 || periodScoreCnt > 0) {
          const avgPeriods = periodScoreCnt > 0 ? round1(periodScoreSum / periodScoreCnt) : scaleMin;
          const accumulatedScore =
            rawDef > 0
              ? normalizeAvacolScore(rawDef, isTenScale, scaleMin, scaleMax)
              : rawInfNum > 4
                ? normalizeAvacolScore(rawInfNum, isTenScale, scaleMin, scaleMax)
                : avgPeriods;

          let finalScore = accumulatedScore;
          let perfLvl = resolveLevel(finalScore);
          let isPassed = finalScore >= passingScore - 1e-6;
          let finalExamObs: string | null = isTenScale ? 'Nota histórica normalizada desde escala 1.0–10.0' : null;

          if (useInformeFinal && isValidInfCode) {
            const natLvl = perfLevelByNationalId.get(rawInfNum);
            if (natLvl) {
              perfLvl = natLvl;
              isPassed = natLvl.isPassing;
              if (isPassed && finalScore < passingScore - 1e-6) {
                finalScore = passingScore;
                finalExamObs = `Informe Final institucional: ${natLvl.code} (aprobado por juicio final sobre promedio ${accumulatedScore.toFixed(1)})`;
              } else if (!isPassed && finalScore >= passingScore - 1e-6) {
                finalScore = round1(passingScore - Math.pow(10, -decimalPlaces));
                finalExamObs = `Informe Final institucional: ${natLvl.code} (reprobado por juicio final sobre promedio ${accumulatedScore.toFixed(1)})`;
              } else {
                finalExamObs = `Informe Final institucional: ${natLvl.code}${isTenScale ? ' (escala histórica 1–10)' : ''}`;
              }
            }
          } else if (Number(b.id_estadoasignatura) === 1 || Number(b.id_estadoasignatura) === 2) {
            isPassed = Number(b.id_estadoasignatura) === 1;
          }

          const yearEndRec = habFin > 0 ? normalizeAvacolScore(habFin, isTenScale, scaleMin, scaleMax) : null;
          const promotionStatus = isPassed ? 'PROMOTED' : 'NOT_PROMOTED';
          const fgKey = `${enrId}|${subjectId}|${enrMeta.academicYearId}`;
          if (!isWinningMat && finalGradeDedup.has(fgKey)) continue;
          finalGradeDedup.set(fgKey, [
            crypto.randomUUID(),
            enrId,
            subjectId,
            enrMeta.academicYearId,
            accumulatedScore,
            null,
            b.update_inffinal ? parseSafeDate(b.update_inffinal, now.toISOString()) : null,
            finalExamObs,
            yearEndRec,
            finalScore,
            perfLvl.id,
            totalAbsences,
            isPassed ? 1 : 0,
            promotionStatus,
            now,
            now,
          ]);
        }
      }

      yrPeriodGrades = await bulkInsert(
        conn,
        targetDb,
        'eva_calificaciones_periodo',
        [
          'id',
          'enrollment_id',
          'subject_id',
          'academic_period_id',
          'teacher_assignment_id',
          'numeric_score',
          'recovery_score',
          'recovery_date',
          'recovery_observation',
          'is_recovered',
          'final_period_score',
          'performance_level_id',
          'is_qualitative',
          'qualitative_code',
          'qualitative_label',
          'is_piar_evaluated',
          'absences_count',
          'absence_alert',
          'teacher_comments',
          'is_locked',
          'closed_modify_reason',
          'closed_modified_by_id',
          'created_at',
          'updated_at',
        ],
        Array.from(periodGradeDedup.values()),
        2000,
      );
      periodGradeDedup.clear();

      yrFinalGrades = await bulkInsert(
        conn,
        targetDb,
        'eva_calificaciones_finales',
        [
          'id',
          'enrollment_id',
          'subject_id',
          'academic_year_id',
          'accumulated_score',
          'final_exam_score',
          'final_exam_date',
          'final_exam_observation',
          'year_end_recovery',
          'final_score',
          'performance_level_id',
          'total_absences',
          'is_passed',
          'promotion_status',
          'created_at',
          'updated_at',
        ],
        Array.from(finalGradeDedup.values()),
        2000,
      );
      finalGradeDedup.clear();

      // 30A. Convivencia del año (eva_convivencia_periodo)
      const behaviorDedup = new Map<string, unknown[]>();
      if (yearPeIds.length > 0) {
        const [dgRows]: any = await conn.query(`
          SELECT dg.id_periodoescolar, dg.id_matricula, dg.nota_comp, dg.observacion, dg.id_director
          FROM \`${sourceDb}\`.sg_directorgrado dg
          WHERE dg.id_periodoescolar IN (${yearPeIds.join(',')})
        `);
        for (const dg of dgRows) {
          const pMeta = periodMetaByAvacolPe.get(Number(dg.id_periodoescolar));
          const enrId = enrollmentIdByAvacolMat.get(Number(dg.id_matricula));
          if (!pMeta || !enrId) continue;
          const enrMeta = enrollmentMetaById.get(enrId);
          if (!enrMeta) continue;
          const score =
            Number(dg.nota_comp || 0) > 0
              ? normalizeAvacolScore(Number(dg.nota_comp), isTenScale, scaleMin, scaleMax)
              : null;
          const obs = cleanStr(dg.observacion);
          if (score === null && !obs) continue;
          const lvl = score !== null ? resolveLevel(score) : null;
          const gradedById = dg.id_director ? userIdByAvacolStaff.get(Number(dg.id_director)) ?? null : null;
          behaviorDedup.set(`${enrId}|${pMeta.periodId}`, [
            crypto.randomUUID(),
            enrId,
            pMeta.periodId,
            enrMeta.academicGroupId,
            score,
            lvl ? lvl.id : null,
            obs,
            gradedById,
            now,
            now,
          ]);
        }
      }
      for (const [bk, info] of boletinBehaviorSums.entries()) {
        if (behaviorDedup.has(bk)) continue;
        const [enrId, periodId] = bk.split('|');
        const avg = clamp(round1(info.sum / info.count), scaleMin, scaleMax);
        const lvl = resolveLevel(avg);
        behaviorDedup.set(bk, [
          crypto.randomUUID(),
          enrId,
          periodId,
          info.groupId,
          avg,
          lvl.id,
          null,
          null,
          now,
          now,
        ]);
      }
      boletinBehaviorSums.clear();

      yrBehavior = await bulkInsert(
        conn,
        targetDb,
        'eva_convivencia_periodo',
        [
          'id',
          'enrollment_id',
          'academic_period_id',
          'academic_group_id',
          'numeric_score',
          'performance_level_id',
          'observation',
          'graded_by_id',
          'created_at',
          'updated_at',
        ],
        Array.from(behaviorDedup.values()),
        2000,
      );
      behaviorDedup.clear();

      // 31A. Asistencia del año (asi_asistencias)
      if (importAttendance && yearPeIds.length > 0) {
        const [attRows]: any = await conn.query(`
          SELECT ae.id_periodoescolar, ae.fecha_inasistencia, ae.id_matricula, ae.id_boletin,
                 ae.estado, ae.id_tipoinasistencia, ae.observ_docente, ae.observacion, ae.id_admin
          FROM \`${sourceDb}\`.sg_asistenciaestudiantes ae
          WHERE ae.id_periodoescolar IN (${yearPeIds.join(',')})
        `);
        const attInsertRows: unknown[][] = [];
        for (const att of attRows) {
          const pMeta = periodMetaByAvacolPe.get(Number(att.id_periodoescolar));
          const enrId = enrollmentIdByAvacolMat.get(Number(att.id_matricula));
          if (!pMeta || !enrId) continue;
          const enrMeta = enrollmentMetaById.get(enrId);
          if (!enrMeta) continue;
          const attDate = parseSafeDate(att.fecha_inasistencia, `${yearCode}-03-01T12:00:00.000Z`);

          let status: 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'LATE' = 'PRESENT';
          const rawEst = String(att.estado || '').toLowerCase();
          if (rawEst === 'tarde') {
            status = 'LATE';
          } else if (rawEst === 'ausente') {
            status = Number(att.id_tipoinasistencia) === 1 ? 'EXCUSED' : 'ABSENT';
          }

          const subjectId = att.id_boletin ? subjectIdByBoletinId.get(Number(att.id_boletin)) ?? null : null;
          const note = cleanStr([att.observ_docente, att.observacion].filter(Boolean).join(' · '), 500);
          const recBy = att.id_admin ? userIdByAvacolStaff.get(Number(att.id_admin)) ?? null : null;

          attInsertRows.push([
            crypto.randomUUID(),
            enrId,
            enrMeta.academicGroupId,
            pMeta.periodId,
            subjectId,
            attDate,
            status,
            note,
            null,
            recBy,
            now,
            now,
          ]);
        }
        yrAttendance = await bulkInsert(
          conn,
          targetDb,
          'asi_asistencias',
          [
            'id',
            'enrollment_id',
            'academic_group_id',
            'academic_period_id',
            'subject_id',
            'attendance_date',
            'status',
            'excuse_note',
            'excuse_file_id',
            'recorded_by_id',
            'created_at',
            'updated_at',
          ],
          attInsertRows,
          2500,
        );
      }

      grandTotalPerfScores += yrPerfScores;
      grandTotalPeriodGrades += yrPeriodGrades;
      grandTotalFinalGrades += yrFinalGrades;
      grandTotalBehavior += yrBehavior;
      grandTotalAttendance += yrAttendance;

      console.log(
        `  [${yearCode}${isTenScale ? ' esc.1-10->1-5' : ''}] desemp_notas=${yrPerfScores} | per_notas=${yrPeriodGrades} | inf_final=${yrFinalGrades} | conv=${yrBehavior} | asist=${yrAttendance}`,
      );
    }

    // 32. Sincronizaciones finales idempotentes CINCO D
    await syncTenantDefaultEnrollmentStatuses(tenantPrisma);
    await syncTenantDefaultEnrollmentRequirements(tenantPrisma);
    await syncTenantAcademicYearStatuses(tenantPrisma);
    await syncTenantInitialSignatures(tenantPrisma);
    await syncTenantDefaultDocumentTemplates(tenantPrisma);

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`\n[import-avacol] IMPORTACIÓN COMPLETA (${elapsedSec}s) para "${officialName}" (${targetDb})!`);
    console.log(`  Años:               ${selectedAnios.length} (${selectedAnios[0].nom_anio}–${selectedAnios[selectedAnios.length - 1].nom_anio})`);
    console.log(`  Estudiantes/Matr.:  ${studentIdByAvacolUser.size} / ${totalEnrollments}`);
    console.log(`  Desempeños/Notas:   ${totalPerfs} / ${grandTotalPerfScores}`);
    console.log(`  Notas Per./Inf.Fin: ${grandTotalPeriodGrades} / ${grandTotalFinalGrades}`);
    console.log(`  Convivencia/Asist.: ${grandTotalBehavior} / ${grandTotalAttendance}`);
    console.log(`  URL local:          http://${slug}.localhost:3100`);
    console.log(`  Perfil 5D:          ${gradingProfile}`);
    console.log(`  Regla Promoción:    ${promotionRuleType} (Informe Final: ${useInformeFinal ? 'SI' : 'NO'})`);
    console.log(`  Admin acceso:       ${adminUser?.email ?? 'jjburgose@gmail.com'}`);
  } finally {
    await tenantPrisma.$disconnect();
    await masterPrisma.$disconnect();
    await conn.end();
  }
}

main().catch((err) => {
  console.error('[import-avacol] Error fatal:', err);
  process.exit(1);
});
