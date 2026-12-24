import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import { seed } from '../src/db/seed.ts';

const db = createDb();
const app = createApp(db, () => new Date('2026-12-24T14:00:00Z'));
let server: ReturnType<typeof app.listen>;
before(async () => {
  await seed(db);
  server = app.listen(0);
});
after(async () => {
  server.close();
  await db.close();
});

test('a real MCP client can order end to end', async () => {
  const { body } = await request(app).post('/api/eval/token').send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
  const url = new URL(`http://localhost:${(server.address() as AddressInfo).port}/mcp`);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${body.token}` } } }));

  const { tools } = await client.listTools();
  assert.equal(tools.length, 10);
  assert.ok(tools.every((t) => t.inputSchema && t.outputSchema));

  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) as Promise<any>;
  const found = (await call('search_restaurants', { maxPrice: 300 })).structuredContent.restaurants[0];
  await call('get_menu', { restaurantId: found.restaurantId });
  await call('add_to_cart', { dishId: found.dishes[0].dishId });
  await call('update_cart_item', { dishId: found.dishes[0].dishId, quantity: 2 });
  assert.equal((await call('view_cart')).structuredContent.items[0].quantity, 2);
  assert.equal((await call('place_order', { confirmationId: 'made-up' })).isError, true);
  const preview = (await call('preview_order')).structuredContent;
  const order = (await call('place_order', { confirmationId: preview.confirmationId })).structuredContent;
  assert.equal((await call('track_order', { orderId: order.orderId })).structuredContent.status, 'PLACED');
  assert.equal((await call('cancel_order', { orderId: order.orderId })).structuredContent.status, 'CANCELLED');
  assert.equal((await call('order_history')).structuredContent.orders[0].orderId, order.orderId);
  await client.close();
});

test('/mcp rejects a missing token', async () => {
  await request(app).post('/mcp').send({}).expect(401);
});
