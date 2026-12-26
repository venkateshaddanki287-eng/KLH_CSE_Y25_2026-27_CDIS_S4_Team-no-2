import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

function mapDatabaseError(err: unknown): AppError | null {
  if (!err || typeof err !== 'object') return null;
  const code = (err as { code?: string }).code;
  // MySQL ER_DUP_ENTRY / PostgreSQL unique_violation
  if (code === 'ER_DUP_ENTRY' || code === '23505') {
    return new AppError(409, 'CONFLICT', 'A record with this identifier or email already exists.');
  }
  // MySQL FK failure / PostgreSQL foreign_key_violation
  if (code === 'ER_NO_REFERENCED_ROW_2' || code === 'ER_ROW_IS_REFERENCED_2' || code === '23503') {
    return new AppError(400, 'INVALID_REFERENCE', 'A referenced record does not exist in this organization.');
  }
  // MySQL CHECK constraint violation / PostgreSQL check_violation
  if (code === 'ER_CHECK_CONSTRAINT_VIOLATED' || code === '23514') {
    return new AppError(400, 'CONSTRAINT_VIOLATION', 'Provided value violates a database constraint.');
  }
  return null;
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'ROUTE_NOT_FOUND', 'API endpoint not found.'));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = res.locals.requestId;

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: firstIssue?.message ?? 'Invalid request payload.',
        details: err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        requestId,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
        requestId,
      },
    });
    return;
  }

  const mapped = mapDatabaseError(err);
  if (mapped) {
    res.status(mapped.statusCode).json({
      error: {
        code: mapped.code,
        message: mapped.message,
        requestId,
      },
    });
    return;
  }

  logger.error('Unhandled request error', {
    requestId,
    method: req.method,
    path: req.originalUrl,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
      requestId,
    },
  });
}
