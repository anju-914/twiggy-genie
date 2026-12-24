import type { RequestHandler } from 'express';
import { HttpError } from './errors.ts';

// Fixed one-minute window per key, kept in memory (the app runs as one instance).
export function rateLimit(max: number, key: (req: any, res: any) => string): RequestHandler {
  const hits = new Map<string, number>();
  let windowStart = Date.now();
  return (req, res, next) => {
    if (Date.now() - windowStart > 60_000) {
      hits.clear();
      windowStart = Date.now();
    }
    const id = key(req, res);
    const count = (hits.get(id) ?? 0) + 1;
    hits.set(id, count);
    if (count > max) throw new HttpError(429, 'Too many requests, wait a minute');
    next();
  };
}
