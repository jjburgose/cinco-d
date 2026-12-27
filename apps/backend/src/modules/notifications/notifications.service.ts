import { Injectable, Logger, type MessageEvent } from '@nestjs/common';
import { Observable, Subject, finalize, interval, map, merge, of } from 'rxjs';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';

export type NotificationSeverityType = 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';

export interface CreateNotificationInput {
  category: string;
  severity?: NotificationSeverityType;
  title: string;
  message: string;
  targetUrl: string;
  entityType?: string;
  entityId?: string;
}

export interface SerializedNotification {
  id: string;
  category: string;
  severity: NotificationSeverityType;
  title: string;
  message: string;
  targetUrl: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

interface ChannelEntry {
  subject: Subject<SerializedNotification>;
  subscribers: number;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly channels = new Map<string, ChannelEntry>();

  constructor(private readonly tenantContextStorage: TenantContextStorage) {}

  private channelKey(tenantId: string, userId: string): string {
    return `${tenantId}:${userId}`;
  }

  private emitLive(tenantId: string, userId: string, notification: SerializedNotification): void {
    const entry = this.channels.get(this.channelKey(tenantId, userId));
    if (entry) {
      entry.subject.next(notification);
    }
  }

  subscribeToUserStream(tenantId: string, userId: string): Observable<MessageEvent> {
    const key = this.channelKey(tenantId, userId);
    let entry = this.channels.get(key);
    if (!entry) {
      entry = { subject: new Subject<SerializedNotification>(), subscribers: 0 };
      this.channels.set(key, entry);
    }
    entry.subscribers += 1;

    const initial$ = of<MessageEvent>({
      type: 'connected',
      data: { connectedAt: new Date().toISOString() },
    });

    const live$ = entry.subject.asObservable().pipe(
      map<SerializedNotification, MessageEvent>((payload) => ({
        type: 'notification',
        data: payload,
      })),
    );

    const heartbeat$ = interval(25_000).pipe(
      map<number, MessageEvent>(() => ({
        type: 'ping',
        data: { ts: Date.now() },
      })),
    );

    return merge(initial$, live$, heartbeat$).pipe(
      finalize(() => {
        const current = this.channels.get(key);
        if (current) {
          current.subscribers -= 1;
          if (current.subscribers <= 0) {
            current.subject.complete();
            this.channels.delete(key);
          }
        }
      }),
    );
  }

  private serialize(row: {
    id: string;
    category: string;
    severity: NotificationSeverityType;
    title: string;
    message: string;
    targetUrl: string;
    entityType: string | null;
    entityId: string | null;
    isRead: boolean;
    readAt: Date | null;
    createdAt: Date;
  }): SerializedNotification {
    return {
      id: row.id,
      category: row.category,
      severity: row.severity,
      title: row.title,
      message: row.message,
      targetUrl: row.targetUrl,
      entityType: row.entityType,
      entityId: row.entityId,
      isRead: row.isRead,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async notifyUser(userId: string, input: CreateNotificationInput): Promise<SerializedNotification> {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const created = await prisma.userNotification.create({
      data: {
        userId,
        category: input.category,
        severity: input.severity ?? 'INFO',
        title: input.title.slice(0, 180),
        message: input.message,
        targetUrl: input.targetUrl.slice(0, 300),
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
      },
    });

    const serialized = this.serialize(created);
    this.emitLive(tenant.id, userId, serialized);
    return serialized;
  }

  async notifyUsers(
    params: { userIds: string[] } & CreateNotificationInput,
  ): Promise<number> {
    const uniqueIds = Array.from(new Set(params.userIds.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const { userIds: _ignored, ...input } = params;
    await Promise.all(uniqueIds.map((uid) => this.notifyUser(uid, input).catch(() => null)));
    return uniqueIds.length;
  }

  async notifyRoles(roleCodes: string[], input: CreateNotificationInput): Promise<number> {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    try {
      const userRoles = await prisma.userRole.findMany({
        where: {
          role: { code: { in: roleCodes } },
          user: { status: 'ACTIVE', deletedAt: null },
        },
        select: { userId: true },
        distinct: ['userId'],
      });

      let count = 0;
      for (const ur of userRoles) {
        const created = await prisma.userNotification.create({
          data: {
            userId: ur.userId,
            category: input.category,
            severity: input.severity ?? 'INFO',
            title: input.title.slice(0, 180),
            message: input.message,
            targetUrl: input.targetUrl.slice(0, 300),
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
          },
        });
        this.emitLive(tenant.id, ur.userId, this.serialize(created));
        count += 1;
      }
      return count;
    } catch (err) {
      this.logger.warn(
        `Error emitiendo notificación a roles [${roleCodes.join(',')}]: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    }
  }

  async listForUser(userId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [unreadCount, rows] = await Promise.all([
      prisma.userNotification.count({ where: { userId, isRead: false } }),
      prisma.userNotification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    return {
      unreadCount,
      items: rows.map((r) => this.serialize(r)),
    };
  }

  async markAsRead(userId: string, notificationId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await prisma.userNotification.updateMany({
      where: { id: notificationId, userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    const unreadCount = await prisma.userNotification.count({
      where: { userId, isRead: false },
    });
    return { id: notificationId, isRead: true, unreadCount };
  }

  async markAllAsRead(userId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await prisma.userNotification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { unreadCount: 0 };
  }
}
