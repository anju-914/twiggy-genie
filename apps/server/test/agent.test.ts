import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { isYes, readLimits } from '../src/agent/constraints.ts';
import type { Llm, Part } from '../src/agent/llm.ts';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import { seed } from '../src/db/seed.ts';

const db = createDb();
// A scripted stand-in for the model: each call returns the next planned answer.
let script: Part[][] = [];
let offered: string[] = [];
const llm: Llm = async ({ tools }, onText) => {
  offered = tools.map((t) => t.name);
  const parts = script.shift() ?? [{ text: 'ok' }];
  parts.forEach((p) => p.text && onText(p.text));
  return { parts, inputTokens: 1, outputTokens: 1 };
};
const app = createApp(db, () => new Date('2026-12-24T14:00:00Z'), llm);
before(() => seed(db));
after(() => db.close());

const tool = (name: string, args: Record<string, unknown> = {}): Part[] => [{ functionCall: { name, args } }];

async function diner() {
  const { body } = await request(app).post('/api/eval/token').send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
  const h = { Authorization: `Bearer ${body.token}` };
  return {
    say: async (message: string) => {
      const res = await request(app).post('/api/chat').set(h).send({ message }).expect(200);
      return res.text.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
    },
    orders: async () => (await request(app).get('/api/orders').set(h)).body,
  };
}
const dishId = async (price: string) => (await db.query(
  `select d.id from dishes d join restaurants r on r.id = d.restaurant_id
   where r.city = 'Bengaluru' and r.is_open and r.open_hours = '10:00-23:00' and d.veg_type = 'veg' and ${price} order by d.id limit 1`,
)).rows[0].id;

test('order is placed only after the user says yes', async () => {
  const u = await diner();
  script = [tool('add_to_cart', { dishId: await dishId('d.price < 400') }), tool('preview_order'), tool('place_order', { confirmationId: 'x' })];
  await u.say('order something');
  assert.ok(!offered.includes('place_order'));
  assert.equal((await u.orders()).length, 0);

  await u.say('yes but wait');
  assert.equal((await u.orders()).length, 0);

  script = [tool('preview_order')];
  await u.say('show it again');
  await u.say('Yes!');
  assert.equal((await u.orders()).length, 1);
});

test('above 2000 needs a second yes', async () => {
  const u = await diner();
  script = [tool('add_to_cart', { dishId: await dishId('d.price >= 150'), quantity: 20 }), tool('preview_order')];
  await u.say('order twenty');
  await u.say('yes');
  assert.equal((await u.orders()).length, 0);
  await u.say('yes');
  assert.equal((await u.orders()).length, 1);
});

test('an allergy said in chat is enforced by code', async () => {
  const u = await diner();
  script = [tool('add_to_cart', { dishId: await dishId(`'peanut' = any(d.allergens)`) })];
  const events = await u.say('order a snack, no peanuts');
  assert.equal(events.find((e) => e.type === 'tool_result').ok, false);
});

test('reading limits and yes', () => {
  assert.deepEqual(readLimits('I am allergic to soy and nuts, I am vegetarian', { allergens: [] }), { diet: 'veg', allergens: ['tree_nut', 'soy'] });
  assert.deepEqual(readLimits('non-veg egg biryani please', { allergens: [] }), { diet: undefined, allergens: [] });
  assert.deepEqual(readLimits('peanut aur dairy nahi', { allergens: [] }).allergens, ['peanut', 'dairy']);
  assert.deepEqual(readLimits('mujhe peanut se allergy hai', { allergens: [] }).allergens, ['peanut']);
  assert.ok(isYes('haan kar do'));
  assert.ok(!isYes('yes make it two'));
  assert.ok(!isYes('no'));
});
