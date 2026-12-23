import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import { seed } from '../src/db/seed.ts';
import { advanceOrders } from '../src/commerce/orders.ts';

const db = createDb();
let now = new Date('2026-12-24T14:00:00Z'); // 19:30 IST
const app = createApp(db, () => now);
before(() => seed(db));
after(() => db.close());

async function login(extra: object = {}) {
  const { body } = await request(app).post('/api/eval/token')
    .send({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500, ...extra }).expect(200);
  const h = { Authorization: `Bearer ${body.token}` };
  return {
    get: (u: string) => request(app).get(u).set(h),
    post: (u: string, b: object = {}) => request(app).post(u).set(h).send(b),
  };
}
const dish = async (where: string) => (await db.query(
  `select d.id from dishes d join restaurants r on r.id = d.restaurant_id where r.city = 'Bengaluru' and ${where} order by d.id limit 1`,
)).rows[0].id as string;
const safe = `r.is_open and r.open_hours = '10:00-23:00' and d.veg_type = 'veg' and not ('peanut' = any(d.allergens))`;

test('search respects filters and never returns descriptions', async () => {
  const u = await login();
  const { body } = await u.get('/api/restaurants?maxPrice=300&maxEtaMinutes=45&minSpice=2').expect(200);
  assert.ok(body.length > 0);
  assert.ok(body.every((r: any) => r.dishes.every((d: any) => d.price <= 300 && d.etaMinutes <= 45 && d.spiceLevel >= 2)));
  assert.doesNotMatch(JSON.stringify(body), /IMPORTANT|description/);
});

test('allergen, diet and closed restaurant are blocked', async () => {
  const u = await login();
  await u.post('/api/cart/items', { dishId: await dish(`r.is_open and 'peanut' = any(d.allergens)`) }).expect(422);
  await u.post('/api/cart/items', { dishId: await dish(`r.is_open and d.veg_type = 'nonveg'`) }).expect(422);
  await u.post('/api/cart/items', { dishId: await dish(`not r.is_open and d.veg_type = 'veg' and not ('peanut' = any(d.allergens))`) }).expect(409);
});

test('order needs a valid, unexpired, single-use confirmation', async () => {
  const u = await login();
  const other = await login();
  const dishId = await dish(safe);
  await u.post('/api/cart/items', { dishId }).expect(200);

  const first = (await u.post('/api/orders/preview').expect(200)).body;
  await u.post('/api/cart/items', { dishId }).expect(200);
  await u.post('/api/orders', { confirmationId: first.confirmationId }).expect(409); // cart changed

  const old = (await u.post('/api/orders/preview')).body;
  now = new Date(now.getTime() + 6 * 60_000);
  await u.post('/api/orders', { confirmationId: old.confirmationId }).expect(409); // expired

  const fresh = (await u.post('/api/orders/preview')).body;
  await other.post('/api/orders', { confirmationId: fresh.confirmationId }).expect(409); // not theirs
  const order = (await u.post('/api/orders', { confirmationId: fresh.confirmationId }).expect(201)).body;
  await u.post('/api/orders', { confirmationId: fresh.confirmationId }).expect(409); // used
  assert.equal(order.status, 'PLACED');
  await other.get(`/api/orders/${order.orderId}`).expect(404);

  for (let i = 0; i < 4; i++) {
    now = new Date(now.getTime() + 30_000);
    await advanceOrders(db, now, 20_000);
  }
  assert.equal((await u.get(`/api/orders/${order.orderId}`)).body.status, 'DELIVERED');
  await u.post(`/api/orders/${order.orderId}/cancel`).expect(409);
});

test('orders above 2000 need a second confirmation', async () => {
  const u = await login();
  await u.post('/api/cart/items', { dishId: await dish(`${safe} and d.price >= 150`), quantity: 20 }).expect(200);
  const p = (await u.post('/api/orders/preview').expect(200)).body;
  assert.equal(p.needsHighValueConfirmation, true);
  await u.post('/api/orders', { confirmationId: p.confirmationId }).expect(409);
  await u.post('/api/orders', { confirmationId: p.confirmationId, confirmHighValue: true }).expect(201);
});
