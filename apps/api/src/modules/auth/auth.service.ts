import crypto from 'crypto';
import { AuditAction, AuditEntityType } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { Request } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { recordAuditLog } from '../../services/audit.service';
import { UnauthorizedError } from '../../utils/errors';

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signAccessToken(payload: {
  userId: string;
  clinicId: string | null;
  role: string;
  email: string;
  doctorProfileId: string | null;
}): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export async function loginUser(email: string, password: string, req: Request) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase().trim() },
    include: {
      doctorProfile: { select: { id: true } },
      clinic: { select: { id: true, name: true, code: true } },
    },
  });

  if (!user || user.deletedAt || !user.isActive) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const validPassword = await bcrypt.compare(password, user.passwordHash);
  if (!validPassword) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const familyId = crypto.randomUUID();
  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86_400_000);

  await prisma.$transaction(async (tx) => {
    await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        userAgent: req.get('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        expiresAt,
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await recordAuditLog(
      {
        clinicId: user.clinicId,
        actorId: user.id,
        actorRole: user.role,
        action: AuditAction.LOGIN,
        entityType: AuditEntityType.USER,
        entityId: user.id,
        req,
      },
      tx
    );
  });

  const accessToken = signAccessToken({
    userId: user.id,
    clinicId: user.clinicId,
    role: user.role,
    email: user.email,
    doctorProfileId: user.doctorProfile?.id ?? null,
  });

  return {
    accessToken,
    rawRefreshToken,
    expiresAt,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      clinicId: user.clinicId,
      clinic: user.clinic,
      doctorProfileId: user.doctorProfile?.id ?? null,
    },
  };
}

export async function rotateRefreshToken(rawRefreshToken: string, req: Request) {
  const tokenHash = hashToken(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          doctorProfile: { select: { id: true } },
          clinic: { select: { id: true, name: true, code: true } },
        },
      },
    },
  });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token');
  }

  // Reuse detection: if an already-revoked token is presented, revoke entire family
  if (existing.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('Refresh token reuse detected. Please log in again.');
  }

  if (existing.expiresAt < new Date() || existing.user.deletedAt || !existing.user.isActive) {
    throw new UnauthorizedError('Refresh token expired or user inactive');
  }

  const newRawRefreshToken = crypto.randomBytes(48).toString('hex');
  const newTokenHash = hashToken(newRawRefreshToken);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86_400_000);

  await prisma.$transaction(async (tx) => {
    const created = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        tokenHash: newTokenHash,
        familyId: existing.familyId,
        userAgent: req.get('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        expiresAt,
      },
    });

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: created.id,
      },
    });
  });

  const accessToken = signAccessToken({
    userId: existing.user.id,
    clinicId: existing.user.clinicId,
    role: existing.user.role,
    email: existing.user.email,
    doctorProfileId: existing.user.doctorProfile?.id ?? null,
  });

  return {
    accessToken,
    rawRefreshToken: newRawRefreshToken,
    expiresAt,
    user: {
      id: existing.user.id,
      email: existing.user.email,
      fullName: existing.user.fullName,
      role: existing.user.role,
      clinicId: existing.user.clinicId,
      clinic: existing.user.clinic,
      doctorProfileId: existing.user.doctorProfile?.id ?? null,
    },
  };
}

export async function logoutUser(rawRefreshToken: string | undefined, req: Request) {
  if (rawRefreshToken) {
    const tokenHash = hashToken(rawRefreshToken);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (existing && !existing.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }

  if (req.user) {
    await recordAuditLog({
      clinicId: req.user.clinicId,
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: AuditAction.LOGOUT,
      entityType: AuditEntityType.USER,
      entityId: req.user.userId,
      req,
    });
  }
}
