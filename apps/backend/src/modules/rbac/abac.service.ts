import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@cincod/shared-types';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';

@Injectable()
export class AbacService {
  constructor(private readonly tenantContextStorage: TenantContextStorage) {}

  /**
   * ABAC-04: Retorna `null` si el usuario tiene alcance global (algún rol con campus_id = NULL)
   * o el arreglo de campus_id permitidos cuando todos sus roles están acotados por sede.
   */
  async getUserAllowedCampusIds(userId: string): Promise<string[] | null> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const userRoles = await prisma.userRole.findMany({
      where: { userId },
      select: { campusId: true },
    });

    if (userRoles.length === 0) {
      return [];
    }

    if (userRoles.some((ur) => ur.campusId === null)) {
      return null;
    }

    return Array.from(
      new Set(userRoles.map((ur) => ur.campusId).filter((id): id is string => Boolean(id))),
    );
  }

  /**
   * ABAC-04: Valida que el usuario pueda operar sobre una sede específica.
   */
  async assertCampusAccess(userId: string, campusId: string): Promise<void> {
    const allowed = await this.getUserAllowedCampusIds(userId);
    if (allowed !== null && !allowed.includes(campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar o modificar recursos de esta sede educativa.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * ABAC-01: Obtiene el perfil docente activo vinculado al usuario autenticado.
   */
  async findTeacherProfileByUserId(userId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.teacherProfile.findFirst({
      where: { userId, deletedAt: null },
      include: {
        user: {
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
        },
      },
    });
  }
}
