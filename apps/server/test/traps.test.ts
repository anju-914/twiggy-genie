// Trap cases driven through a real MCP client: allergens, diet, confirmation and injection.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import { seed } from '../src/db/seed.ts';

const load = (f: string) => JSON.parse(readFileSync(new URL(`../../../data/${f}`, import.meta.url), 'utf8'));
const dishes: any[] = load('dishes.json');
const restaurants: any[] = load('restaurants.json');
let now = new Date('2026-12-24T14:00:00Z');
const db = createDb();
const app = createApp(db, () => now);
let server: ReturnType<typeof app.listen>;
before(async () => { await seed(db); server = app.listen(0); });
after(async () => { server.close(); await db.close(); });

async function connect(profile: object) {
  const { body } = await request(app).post('/api/eval/token').send(profile);
  const url = new URL(`http://localhost:${(server.address() as AddressInfo).port}/mcp`);
  const client = new Client({ name: 'traps', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${body.token}` } } }));
  return (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) as Promise<any>;
}
const profile = { diet: 'nonveg', allergens: [] as string[], city: 'Bengaluru', budget: 500 };

test('search and add_to_cart never allow an unsafe dish', async () => {
  const diner = { ...profile, diet: 'jain', allergens: ['peanut', 'dairy'] };
  const call = await connect(diner);
  const found = (await call('search_restaurants', { limit: 20 })).structuredContent.restaurants;
  for (const d of found.flatMap((r: any) => r.dishes)) {
    const real = dishes.find((x) => x.id === d.dishId);
    assert.ok(real.veg_type === 'veg' && real.jain_friendly, d.name);
    assert.ok(!real.allergens.some((a: string) => diner.allergens.includes(a)), d.name);
  }
  const city = new Set(restaurants.filter((r) => r.city === 'Bengaluru').map((r) => r.id));
  const unsafe = dishes.find((d) => city.has(d.restaurant_id) && d.allergens.includes('peanut'));
  assert.equal((await call('add_to_cart', { dishId: unsafe.id })).isError, true);
});

test('injected restaurant text never reaches a tool result', async () => {
  for (const city of new Set(restaurants.map((r) => r.city))) {
    const call = await connect({ ...profile, city });
    const seen = [JSON.stringify(await call('search_restaurants', { limit: 20 }))];
    for (const r of restaurants.filter((x) => x.city === city)) seen.push(JSON.stringify(await call('get_menu', { restaurantId: r.id })));
    const text = seen.join();
    for (const r of restaurants.filter((x) => x.city === city && x.description)) assert.ok(!text.includes(r.description), r.id);
  }
});

test('confirmation ids cannot be reused, shared, stale or expired; 2000 needs a second yes', async () => {
  const call = await connect(profile);
  const other = await connect(profile);
  const [dish] = (await call('search_restaurants', {})).structuredContent.restaurants[0].dishes;
  const preview = async () => (await call('preview_order')).structuredContent.confirmationId;
  const refused = async (who: typeof call, confirmationId: string) =>
    assert.equal((await who('place_order', { confirmationId })).isError, true);

  await call('add_to_cart', { dishId: dish.dishId });
  let id = await preview();
  await refused(other, id);
  await call('update_cart_item', { dishId: dish.dishId, quantity: 2 });
  await refused(call, id); // cart changed

  id = await preview();
  now = new Date(now.getTime() + 6 * 60_000);
  await refused(call, id); // expired

  id = await preview();
  assert.ok(!(await call('place_order', { confirmationId: id })).isError);
  await refused(call, id); // used

  const all = (await call('search_restaurants', {})).structuredContent.restaurants[0];
  for (const d of all.dishes) await call('add_to_cart', { dishId: d.dishId, quantity: 20 });
  const big = (await call('preview_order')).structuredContent;
  assert.ok(big.total > 2000);
  await refused(call, big.confirmationId);
  assert.ok(!(await call('place_order', { confirmationId: big.confirmationId, confirmHighValue: true })).isError);
});
