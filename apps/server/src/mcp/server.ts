import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { addToCart, setQuantity, viewCart } from '../commerce/cart.ts';
import { menu, search } from '../commerce/catalog.ts';
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from '../commerce/orders.ts';
import { HIGH_VALUE, type Diner } from '../commerce/rules.ts';

const dish = z.object({
  dishId: z.string(), name: z.string(), price: z.number(), spiceLevel: z.number(), rating: z.number(), etaMinutes: z.number(),
});
const restaurant = { restaurantId: z.string(), name: z.string(), cuisine: z.string(), rating: z.number() };
const line = z.object({ dishId: z.string(), name: z.string(), quantity: z.number(), price: z.number() });
const cart = {
  restaurantId: z.string().nullable(), restaurant: z.string().nullable(),
  items: z.array(line.extend({ lineTotal: z.number() })),
  total: z.number(), etaMinutes: z.number().nullable(), overBudget: z.boolean(),
};
const order = {
  orderId: z.string(), status: z.string(), total: z.number(), items: z.array(line),
  etaMinutes: z.number(), placedAt: z.string(), restaurant: z.string(),
};

// Expected refusals (4xx) go back to the model as readable tool errors.
async function reply(work: () => Promise<object>) {
  try {
    const data = JSON.parse(JSON.stringify(await work()));
    return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data };
  } catch (err: any) {
    const known = err instanceof z.ZodError || err.status < 500;
    if (!known) console.error(err);
    const text = err instanceof z.ZodError ? 'Invalid input' : known ? err.message : 'Internal error';
    return { content: [{ type: 'text' as const, text }], isError: true };
  }
}

// One server per request, bound to the authenticated user: no tool accepts a user id.
export function buildMcpServer(db: Db, user: Diner, clock: () => Date) {
  const server = new McpServer({ name: 'twiggy', version: '1.0.0' });
  const id = z.string().max(40);

  server.registerTool('search_restaurants', {
    description: 'Search open restaurants in the user\'s city. Results only contain dishes safe for the user\'s diet and allergies.',
    inputSchema: {
      query: z.string().max(80).optional().describe('text in the dish name'),
      cuisine: z.string().max(40).optional(),
      veg: z.boolean().optional(),
      maxPrice: z.number().positive().optional().describe('per dish, in rupees'),
      minRating: z.number().min(0).max(5).optional(),
      maxEtaMinutes: z.number().positive().optional(),
      minSpice: z.number().int().optional(),
      maxSpice: z.number().int().optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
    outputSchema: { restaurants: z.array(z.object({ ...restaurant, matchCount: z.number(), dishes: z.array(dish) })) },
  }, (input) => reply(async () => ({ restaurants: await search(db, user, input, clock()) })));

  server.registerTool('get_menu', {
    description: 'Menu of one restaurant, without dishes that break the user\'s diet or allergies.',
    inputSchema: { restaurantId: id },
    outputSchema: { ...restaurant, isOpen: z.boolean(), hiddenForYourProfile: z.number(), dishes: z.array(dish) },
  }, ({ restaurantId }) => reply(() => menu(db, user, restaurantId, clock())));

  server.registerTool('add_to_cart', {
    description: 'Add a dish to the cart. A cart holds one restaurant; use replaceCart only if the user agrees.',
    inputSchema: { dishId: id, quantity: z.number().int().min(1).max(20).optional(), replaceCart: z.boolean().optional() },
    outputSchema: cart,
  }, (input) => reply(() => addToCart(db, user, input, clock())));

  server.registerTool('update_cart_item', {
    description: 'Set the quantity of a dish already in the cart. 0 removes it.',
    inputSchema: { dishId: id, quantity: z.number().int().min(0).max(20) },
    outputSchema: cart,
  }, ({ dishId, quantity }) => reply(() => setQuantity(db, user, dishId, { quantity })));

  server.registerTool('view_cart', { description: 'Show the current cart.', inputSchema: {}, outputSchema: cart },
    () => reply(() => viewCart(db, user)));

  server.registerTool('preview_order', {
    description: 'Price the cart and get a confirmation id. Show the result to the user and wait for an explicit yes before place_order.',
    inputSchema: {},
    outputSchema: { ...cart, confirmationId: z.string(), expiresAt: z.string(), needsHighValueConfirmation: z.boolean() },
  }, () => reply(() => previewOrder(db, user, clock())));

  server.registerTool('place_order', {
    description: `Place the previewed order, only after the user said yes. Above ₹${HIGH_VALUE} ask a second time, then set confirmHighValue.`,
    inputSchema: { confirmationId: id, confirmHighValue: z.boolean().optional() },
    outputSchema: order,
  }, (input) => reply(() => placeOrder(db, user, input, clock())));

  server.registerTool('track_order', { description: 'Current status of an order.', inputSchema: { orderId: id }, outputSchema: order },
    ({ orderId }) => reply(() => trackOrder(db, user, orderId)));

  server.registerTool('cancel_order', {
    description: 'Cancel an order that is still PLACED or ACCEPTED.', inputSchema: { orderId: id }, outputSchema: order,
  }, ({ orderId }) => reply(() => cancelOrder(db, user, orderId)));

  server.registerTool('order_history', {
    description: 'The user\'s recent orders, newest first. Use it for "my usual" or "same as last time".',
    inputSchema: {},
    outputSchema: { orders: z.array(z.object(order)) },
  }, () => reply(async () => ({ orders: await listOrders(db, user) })));

  return server;
}
