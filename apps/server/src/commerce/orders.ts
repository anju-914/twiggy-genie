import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { HttpError } from '../errors.ts';
import { readCart, viewCart } from './cart.ts';
import { HIGH_VALUE, isOpen, violation, type Diner } from './rules.ts';

const TTL_MS = 5 * 60_000;
const uuid = z.uuid();
export const placeSchema = z.object({
  confirmationId: uuid,
  confirmHighValue: z.boolean().default(false).describe(`required above ₹${HIGH_VALUE}, only after the user agrees again`),
});

// Re-checked at preview and at place time: profile or opening status may have changed.
async function checkedCart(db: Db, user: Diner, now: Date) {
  const rows = await readCart(db, user);
  if (!rows.length) throw new HttpError(409, 'Cart is empty');
  if (rows[0].city !== user.city) throw new HttpError(409, 'Cart is from another city');
  if (!isOpen(rows[0], now)) throw new HttpError(409, 'Restaurant is closed');
  for (const x of rows) {
    const problem = violation(user, { ...x, name: x.dish });
    if (problem) throw new HttpError(422, problem);
  }
  return { rows, total: rows.reduce((sum, x) => sum + x.price * x.quantity, 0) };
}

export async function previewOrder(db: Db, user: Diner, now: Date) {
  const { rows, total } = await checkedCart(db, user, now);
  const expiresAt = new Date(now.getTime() + TTL_MS);
  const { rows: [c] } = await db.query(
    'insert into confirmations (user_id, cart_version, total, expires_at) values ($1,$2,$3,$4) returning id',
    [user.id, rows[0].version, total, expiresAt],
  );
  return { confirmationId: c.id as string, expiresAt: expiresAt.toISOString(), ...(await viewCart(db, user)), needsHighValueConfirmation: total > HIGH_VALUE };
}

export async function placeOrder(db: Db, user: Diner, input: unknown, now: Date) {
  const { confirmationId, confirmHighValue } = placeSchema.parse(input);
  const invalid = () => new HttpError(409, 'Confirmation is invalid, expired or used. Preview the order again.');
  const found = (await db.query(
    'select total from confirmations where id = $1 and user_id = $2 and used_at is null and expires_at > $3',
    [confirmationId, user.id, now],
  )).rows[0];
  if (!found) throw invalid();
  if (found.total > HIGH_VALUE && !confirmHighValue) {
    throw new HttpError(409, `Order is ₹${found.total}, above ₹${HIGH_VALUE}. Ask the user again, then set confirmHighValue.`);
  }
  // Atomic claim: two parallel calls cannot both use one confirmation.
  const claim = (await db.query(
    'update confirmations set used_at = $3 where id = $1 and user_id = $2 and used_at is null returning cart_version, total',
    [confirmationId, user.id, now],
  )).rows[0];
  if (!claim) throw invalid();

  const { rows, total } = await checkedCart(db, user, now);
  if (rows[0].version !== claim.cart_version || total !== claim.total) throw new HttpError(409, 'Cart changed. Preview the order again.');

  const { etaMinutes } = await viewCart(db, user);
  const items = rows.map((x) => ({ dishId: x.dish_id, name: x.dish, quantity: x.quantity, price: x.price }));
  // One statement: the order is created and the cart emptied together, only if the cart is unchanged.
  const { rows: [order] } = await db.query(
    `with c as (update carts set version = version + 1, restaurant_id = null where user_id = $1 and version = $7 returning user_id),
          cleared as (delete from cart_items where user_id in (select user_id from c))
     insert into orders (user_id, restaurant_id, total, items, eta_minutes, created_at, status_updated_at)
     select user_id, $2, $3::int, $4::jsonb, $5::int, $6::timestamptz, $6::timestamptz from c returning id`,
    [user.id, rows[0].restaurant_id, total, JSON.stringify(items), etaMinutes, now, rows[0].version],
  );
  if (!order) throw new HttpError(409, 'Cart changed. Preview the order again.');
  return trackOrder(db, user, order.id);
}

const ORDER = `o.id as "orderId", o.status, o.total, o.items, o.eta_minutes as "etaMinutes", o.created_at as "placedAt", r.name as restaurant
  from orders o join restaurants r on r.id = o.restaurant_id`;

export async function listOrders(db: Db, user: Diner) {
  return (await db.query(`select ${ORDER} where o.user_id = $1 order by o.created_at desc limit 20`, [user.id])).rows;
}

export async function trackOrder(db: Db, user: Diner, orderId: string) {
  const order = (await db.query(`select ${ORDER} where o.id = $1 and o.user_id = $2`, [uuid.parse(orderId), user.id])).rows[0];
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

export async function cancelOrder(db: Db, user: Diner, orderId: string) {
  await trackOrder(db, user, orderId);
  const { rows } = await db.query(
    `update orders set status = 'CANCELLED' where id = $1 and user_id = $2 and status in ('PLACED','ACCEPTED') returning id`,
    [orderId, user.id],
  );
  if (!rows[0]) throw new HttpError(409, 'Order can no longer be cancelled');
  return trackOrder(db, user, orderId);
}

// Order simulator: each call moves every due order one step forward.
export async function advanceOrders(db: Db, now: Date, stepMs: number) {
  await db.query(
    `update orders set status_updated_at = $1, status = case status
       when 'PLACED' then 'ACCEPTED' when 'ACCEPTED' then 'PREPARING'
       when 'PREPARING' then 'OUT_FOR_DELIVERY' else 'DELIVERED' end
     where status not in ('DELIVERED','CANCELLED') and status_updated_at <= $2`,
    [now, new Date(now.getTime() - stepMs)],
  );
}
