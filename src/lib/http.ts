import type { ZodError } from 'zod';
import { WeatherUnavailableError } from './open-meteo';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, 'VALIDATION_ERROR', message, details);

// Reports EVERY failing field at once so the caller can fix them in one go.
export function validationError(error: ZodError): ApiError {
  const details = error.issues.map((issue) => {
    const keys = 'keys' in issue ? (issue.keys as string[]) : null;
    const path = issue.path.map(String).join('.');
    return { field: keys ? keys.join(', ') : path || 'body', message: issue.message };
  });
  return badRequest('Validation failed', details);
}

export function ok<T>(data: T, status = 200): Response {
  return Response.json({ data }, { status });
}

export function errorResponse(err: unknown): Response {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong';
  let details: unknown;

  if (err instanceof ApiError) {
    ({ status, code, message, details } = err);
  } else if (err instanceof WeatherUnavailableError) {
    status = 503;
    code = 'WEATHER_UNAVAILABLE';
    message = err.message;
  } else {
    // Log the real error on the server; never show internals to the caller.
    console.error('Unhandled error:', err);
  }

  return Response.json(
    { error: { code, message, ...(details !== undefined && { details }) } },
    { status },
  );
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw badRequest('Request body must be valid JSON');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

// Wraps every route so any error becomes the standard JSON error format.
export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      return await fn(req);
    } catch (err) {
      return errorResponse(err);
    }
  };
}