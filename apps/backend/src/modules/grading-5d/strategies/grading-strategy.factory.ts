import { Injectable } from '@nestjs/common';
import type { GradingProfileCode } from '@cincod/shared-types';
import { TenantContextStorage } from '../../../core/tenancy/tenant-context.storage';
import type { IGradingStrategy } from './grading-strategy.interface';
import { Integral5dStrategy } from './integral-5d.strategy';
import { PartialSimpleStrategy } from './partial-simple.strategy';
import { PerformanceOnlyStrategy } from './performance-only.strategy';

/**
 * Fábrica Strategy desacoplada por `tenant.gradingProfile`.
 * Nunca evalúa slugs ni nombres de colegio: conecta cada perfil oficial con su estrategia:
 * - `PARTIAL_SIMPLE` (Fase 5A) -> `PartialSimpleStrategy`
 * - `PERFORMANCE_ONLY` (Fase 5B) -> `PerformanceOnlyStrategy`
 * - `INTEGRAL_5D` (Fase 5C) -> `Integral5dStrategy`
 */
@Injectable()
export class GradingStrategyFactory {
  private readonly strategies = new Map<GradingProfileCode, IGradingStrategy>();

  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    partialSimpleStrategy: PartialSimpleStrategy,
    performanceOnlyStrategy: PerformanceOnlyStrategy,
    integral5dStrategy: Integral5dStrategy,
  ) {
    this.strategies.set('PARTIAL_SIMPLE', partialSimpleStrategy);
    this.strategies.set('PERFORMANCE_ONLY', performanceOnlyStrategy);
    this.strategies.set('INTEGRAL_5D', integral5dStrategy);
  }

  getStrategy(profile: GradingProfileCode): IGradingStrategy {
    return this.strategies.get(profile) ?? this.strategies.get('PERFORMANCE_ONLY')!;
  }

  resolveForCurrentTenant(): IGradingStrategy {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const profile: GradingProfileCode = tenant.gradingProfile ?? 'PERFORMANCE_ONLY';
    return this.getStrategy(profile);
  }
}
