import { Prisma } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { AppError } from '../utils/errors';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, path: req.originalUrl, method: req.method }, err.message);
    }
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.code === 'PDF_ERROR' ? { stage: 'PDF_ERROR' } : {}),
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Invalid request payload',
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: err.errors.map((e) => ({
          path: e.path.join('.'),
          message: e.message,
        })),
      },
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({
        success: false,
        message: 'A record with the same unique identifier or slot already exists.',
        error: {
          code: 'UNIQUE_CONSTRAINT_VIOLATION',
          message: 'A record with the same unique identifier or slot already exists.',
          details: err.meta,
        },
      });
      return;
    }
    if (err.code === 'P2023') {
      res.status(400).json({
        success: false,
        message: 'Invalid identifier format.',
        error: {
          code: 'INVALID_ID',
          message: 'Invalid identifier format.',
        },
      });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({
        success: false,
        message: 'Requested record could not be found.',
        error: {
          code: 'RECORD_NOT_FOUND',
          message: 'Requested record could not be found.',
        },
      });
      return;
    }
  }

  logger.error({ err, path: req.originalUrl, method: req.method }, 'Unhandled server error');

  const safeMsg =
    env.NODE_ENV === 'production'
      ? 'An unexpected error occurred'
      : (err as Error)?.message || 'Internal server error';

  res.status(500).json({
    success: false,
    message: safeMsg,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: safeMsg,
    },
  });
}
