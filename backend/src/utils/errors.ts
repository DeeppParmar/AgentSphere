import type { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = (req as Request & { requestId?: string }).requestId ?? 'unknown';

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details ?? {}),
      },
    });
    return;
  }

  // Never leak stack traces, DB internals, or credentials to end users
  const pgCode = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (pgCode === '23505') {
    res.status(409).json({
      error: { code: 'CONFLICT', message: 'A record with this identifier already exists.', requestId },
    });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({
      error: { code: 'INVALID_REFERENCE', message: 'Referenced resource does not exist in this organization.', requestId },
    });
    return;
  }

  console.error(JSON.stringify({ level: 'error', requestId, msg: err instanceof Error ? err.message : 'Internal error' }));
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Please try again.',
      requestId,
    },
  });
}
