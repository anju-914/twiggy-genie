import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import { seedDemoUsers } from '../src/db/demo.ts';
import { seed } from '../src/db/seed.ts';

test('the page is served and the demo login works', async () => {
  const db = createDb();
  await seed(db);
  await seedDemoUsers(db);
  await seedDemoUsers(db);
  const app = createApp(db);
  assert.match((await request(app).get('/').expect(200)).text, /Twiggy Genie/);
  await request(app).post('/api/auth/login').send({ email: 'veg@twiggy.demo', password: 'twiggy-demo-123' }).expect(200);
  const tries = [];
  for (let i = 0; i < 25; i++) {
    tries.push((await request(app).post('/api/auth/login').send({ email: 'x@y.com', password: 'wrong-password' })).status);
  }
  assert.ok(tries.includes(429));
  await db.close();
});
