import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient as MasterPrismaClient } from '@prisma/client-master';

@Injectable()
export class MasterPrismaService
  extends MasterPrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(MasterPrismaService.name);

  constructor() {
    super({
      log:
        process.env.NODE_ENV === 'development'
          ? ['warn', 'error']
          : ['error'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Conectado a la base de datos maestra db_cincod');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Desconectado de la base de datos maestra db_cincod');
  }
}
