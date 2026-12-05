import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export interface PatientJwtPayload {
  role: 'PATIENT';
  phone: string;
  primaryPatientId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      patientUser?: PatientJwtPayload;
    }
  }
}

export function authenticatePatient(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing or invalid patient Authorization header'));
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as PatientJwtPayload;
    if (decoded.role !== 'PATIENT' || !decoded.phone) {
      next(new ForbiddenError('Token is not scoped for patient portal access'));
      return;
    }
    req.patientUser = decoded;
    next();
  } catch {
    next(new UnauthorizedError('Patient session token is invalid or expired'));
  }
}
