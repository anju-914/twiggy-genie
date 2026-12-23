import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Db } from './db/client.ts';
import { HttpError } from './errors.ts';
import { hashToken } from './auth/crypto.ts';
import { credentialsSchema, profileSchema } from './auth/profile.ts';
import { createUser, issueToken, login, updateProfile, userFromToken } from './auth/service.ts';

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '50kb' }));

  const bearer = (header?: string) => header?.match(/^Bearer (\S+)$/i)?.[1] ?? '';
  const auth: RequestHandler = async (req, res, next) => {
    const user = await userFromToken(db, bearer(req.headers.authorization));
    if (!user) throw new HttpError(401, 'Missing or invalid token');
    res.locals.user = user;
    next();
  };

  app.get('/health', (_req, res) => void res.json({ ok: true }));

  app.post('/api/auth/signup', async (req, res) => {
    const { email, password } = credentialsSchema.parse(req.body);
    const id = await createUser(db, profileSchema.parse(req.body), email, password);
    res.status(201).json({ token: await issueToken(db, id) });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = credentialsSchema.parse(req.body);
    res.json({ token: await login(db, email, password) });
  });

  app.post('/api/auth/logout', auth, async (req, res) => {
    await db.query('delete from api_tokens where token_hash = $1', [hashToken(bearer(req.headers.authorization))]);
    res.status(204).end();
  });

  app.get('/api/me', auth, (_req, res) => void res.json(res.locals.user));
  app.put('/api/me', auth, async (req, res) => {
    res.json(await updateProfile(db, res.locals.user.id, profileSchema.parse(req.body)));
  });

  // Required by the brief: every call creates a fresh user.
  app.post('/api/eval/token', async (req, res) => {
    const id = await createUser(db, profileSchema.parse(req.body), `eval-${randomUUID()}@eval.local`);
    res.json({ token: await issueToken(db, id) });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof z.ZodError) {
      return void res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    }
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Internal error' : err.message });
  };
  app.use(onError);
  return app;
}
