import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import { seed } from '../src/db/seed.ts';

const db = createDb();
const app = createApp(db);
before(() => seed(db));
after(() => db.close());

const profile = { diet: 'veg', allergens: ['Peanuts'], city: 'bangalore', budget: 500 };
const me = (token: string) => request(app).get('/api/me').set('Authorization', `Bearer ${token}`);

test('eval token creates a fresh user with the profile', async () => {
  const a = await request(app).post('/api/eval/token').send(profile).expect(200);
  const b = await request(app).post('/api/eval/token').send(profile).expect(200);
  const userA = (await me(a.body.token).expect(200)).body;
  const userB = (await me(b.body.token).expect(200)).body;
  assert.notEqual(userA.id, userB.id);
  assert.equal(userA.city, 'Bengaluru');
  assert.deepEqual(userA.allergens, ['peanut']);
});

test('bad profiles are rejected', async () => {
  await request(app).post('/api/eval/token').send({ ...profile, allergens: ['mustard'] }).expect(400);
  await request(app).post('/api/eval/token').send({ ...profile, diet: 'keto' }).expect(400);
  await request(app).post('/api/eval/token').send({ ...profile, city: 'Jaipur' }).expect(400);
});

test('signup, login, logout', async () => {
  const body = { ...profile, email: 'a@b.com', password: 'secret-pass' };
  await request(app).post('/api/auth/signup').send(body).expect(201);
  await request(app).post('/api/auth/signup').send(body).expect(409);
  await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'wrong-pass' }).expect(401);
  const { body: { token } } = await request(app).post('/api/auth/login').send(body).expect(200);
  await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`).expect(204);
  await me(token).expect(401);
  await me('nonsense').expect(401);
});
