import { Role } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../utils/errors';

export interface AuthUser {
  userId: string;
  clinicId: string | null;
  role: Role;
  email: string;
  doctorProfileId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing or invalid Authorization header'));
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    next(new UnauthorizedError('Access token is invalid or expired'));
  }
}

export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError(`Role ${req.user.role} is not authorized for this resource`));
      return;
    }
    next();
  };
}

/**
 * Resolves the effective clinicId for multi-tenant isolation.
 * Non-SUPER_ADMIN users are strictly pinned to their own clinicId.
 */
export function resolveClinicId(req: Request, requestedClinicId?: string): string {
  if (!req.user) {
    throw new UnauthorizedError();
  }
  if (req.user.role === Role.SUPER_ADMIN) {
    const cid = requestedClinicId || (req.headers['x-clinic-id'] as string | undefined) || req.user.clinicId;
    if (!cid) {
      throw new BadRequestError('clinicId must be provided for SUPER_ADMIN operations');
    }
    return cid;
  }
  if (!req.user.clinicId) {
    throw new ForbiddenError('User is not assigned to any clinic');
  }
  if (requestedClinicId && requestedClinicId !== req.user.clinicId) {
    throw new ForbiddenError('Cross-clinic access is forbidden');
  }
  return req.user.clinicId;
}
