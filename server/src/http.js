import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (code, msg) => new HttpError(400, code, msg);
export const notFound = (what = 'not_found') => new HttpError(404, what);
export const conflict = (code, msg) => new HttpError(409, code, msg);

/** Parse with a zod schema, turning failures into 400s. */
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    throw new HttpError(400, 'validation_error', msg);
  }
  return r.data;
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'invalid_json' });
  }
  if (err?.code === '23505') {
    return res.status(409).json({ error: 'duplicate', message: err.detail || 'Already exists' });
  }
  console.error(err);
  res.status(500).json({ error: 'server_error' });
}

export const uuid = z.uuid();
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const password = z.string().min(8, 'at least 8 characters').max(200);
