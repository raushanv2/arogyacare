import { AuditAction, AuditEntityType, Prisma, Role } from '@prisma/client';
import { Request } from 'express';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';

export interface AuditEntryInput {
  clinicId?: string | null;
  actorId: string;
  actorRole: Role;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  patientId?: string | null;
  metadata?: Record<string, unknown>;
  req?: Request;
}

export async function recordAuditLog(
  input: AuditEntryInput,
  tx?: Prisma.TransactionClient
): Promise<void> {
  const client = tx ?? prisma;
  try {
    await client.auditLog.create({
      data: {
        clinicId: input.clinicId ?? null,
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        patientId: input.patientId ?? null,
        metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
        ipAddress: input.req?.ip ?? null,
        userAgent: input.req?.get('user-agent') ?? null,
      },
    });
  } catch (err) {
    // Audit failure inside a standalone read shouldn't crash request, but must be logged loudly
    logger.error({ err, input }, 'Failed to write immutable audit log');
    if (tx) {
      throw err;
    }
  }
}
