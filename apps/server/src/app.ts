import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Db } from './db/client.ts';
import { chat } from './agent/genie.ts';
import { gemini, type Llm } from './agent/llm.ts';
import { addToCart, setQuantity, viewCart } from './commerce/cart.ts';
import { menu, search } from './commerce/catalog.ts';
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from './commerce/orders.ts';
import { HttpError } from './errors.ts';
import { rateLimit } from './limit.ts';
import { hashToken } from './auth/crypto.ts';
import { credentialsSchema, profileSchema } from './auth/profile.ts';
import { buildMcpServer } from './mcp/server.ts';
import { createUser, issueToken, login, updateProfile, userFromToken } from './auth/service.ts';

const fromEnv = () =>
  process.env.GEMINI_API_KEY ? gemini(process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL) : null;

export function createApp(db: Db, clock = () => new Date(), llm: Llm | null = fromEnv()) {
  const app = express();
  app.set('trust proxy', 1); // behind the host's proxy, so req.ip is the caller
  const loginLimit = rateLimit(20, (req) => req.ip);
  const tokenLimit = rateLimit(120, (req) => req.ip);
  const chatLimit = rateLimit(20, (_req, res) => res.locals.user.id);
  app.use(express.json({ limit: '50kb' }));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

  const bearer = (header?: string) => header?.match(/^Bearer (\S+)$/i)?.[1] ?? '';
  const auth: RequestHandler = async (req, res, next) => {
    const user = await userFromToken(db, bearer(req.headers.authorization));
    if (!user) throw new HttpError(401, 'Missing or invalid token');
    res.locals.user = user;
    next();
  };

  app.get('/health', (_req, res) => void res.json({ ok: true }));

  app.post('/api/auth/signup', loginLimit, async (req, res) => {
    const { email, password } = credentialsSchema.parse(req.body);
    const id = await createUser(db, profileSchema.parse(req.body), email, password);
    res.status(201).json({ token: await issueToken(db, id) });
  });

  app.post('/api/auth/login', loginLimit, async (req, res) => {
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

  const user = (res: express.Response) => res.locals.user;
  const param = (v: string | string[]) => String(v);
  app.get('/api/restaurants', auth, async (req, res) => void res.json(await search(db, user(res), req.query, clock())));
  app.get('/api/restaurants/:id/menu', auth, async (req, res) => void res.json(await menu(db, user(res), param(req.params.id), clock())));
  app.get('/api/cart', auth, async (_req, res) => void res.json(await viewCart(db, user(res))));
  app.post('/api/cart/items', auth, async (req, res) => void res.json(await addToCart(db, user(res), req.body, clock())));
  app.put('/api/cart/items/:dishId', auth, async (req, res) => void res.json(await setQuantity(db, user(res), param(req.params.dishId), req.body)));
  app.post('/api/orders/preview', auth, async (_req, res) => void res.json(await previewOrder(db, user(res), clock())));
  app.post('/api/orders', auth, async (req, res) => void res.status(201).json(await placeOrder(db, user(res), req.body, clock())));
  app.get('/api/orders', auth, async (_req, res) => void res.json(await listOrders(db, user(res))));
  app.get('/api/orders/:id', auth, async (req, res) => void res.json(await trackOrder(db, user(res), param(req.params.id))));
  // Pushes each status change to the page until the order is finished.
  app.get('/api/orders/:id/stream', auth, async (req, res) => {
    let order: any = await trackOrder(db, user(res), param(req.params.id));
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    let last = '';
    while (!res.destroyed) {
      if (order.status !== last) res.write(`data: ${JSON.stringify(order)}\n\n`);
      last = order.status;
      if (last === 'DELIVERED' || last === 'CANCELLED') break;
      await new Promise((r) => setTimeout(r, 2000));
      order = await trackOrder(db, user(res), order.orderId);
    }
    res.end();
  });
  app.post('/api/orders/:id/cancel', auth, async (req, res) => void res.json(await cancelOrder(db, user(res), param(req.params.id))));

  // Genie chat, streamed as server-sent events.
  app.post('/api/chat', auth, chatLimit, async (req, res) => {
    const { message } = z.object({ message: z.string().trim().min(1).max(500) }).parse(req.body);
    if (!llm) throw new HttpError(503, 'Chat is not configured');
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
    const emit = (event: object) => void res.write(`data: ${JSON.stringify(event)}\n\n`);
    try {
      await chat({ db, llm, clock }, user(res), message, emit);
    } catch (err) {
      console.error(err);
      emit({ type: 'error', message: 'Genie is busy right now. Please try again in a minute.' });
    }
    res.end();
  });
  app.post('/api/chat/reset', auth, async (_req, res) => {
    await db.query('delete from chats where user_id = $1', [user(res).id]);
    res.status(204).end();
  });

  // Required by the brief: every call creates a fresh user.
  app.post('/api/eval/token', tokenLimit, async (req, res) => {
    const id = await createUser(db, profileSchema.parse(req.body), `eval-${randomUUID()}@eval.local`);
    res.json({ token: await issueToken(db, id) });
  });

  // Stateless Streamable HTTP: every request is authenticated on its own.
  app.post('/mcp', auth, async (req, res) => {
    const server = buildMcpServer(db, user(res), clock);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all('/mcp', (_req, res) => void res.status(405).set('Allow', 'POST').end());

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
