import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { HttpError } from '../errors.ts';
import { etaMinutes, isOpen, violation, type Diner } from './rules.ts';

export const addSchema = z.object({
  dishId: z.string().max(20),
  quantity: z.number().int().min(1).max(20).default(1),
  replaceCart: z.boolean().default(false).describe('empty a cart from another restaurant first'),
});
export const quantitySchema = z.object({ quantity: z.number().int().min(0).max(20) });

// One query, so the items and the cart version always belong together.
export async function readCart(db: Db, user: Diner) {
  const { rows } = await db.query(
    `select c.version, i.quantity, d.id as dish_id, d.name as dish, d.price, d.prep_minutes, d.veg_type,
            d.jain_friendly, d.allergens, r.id as restaurant_id, r.name as restaurant, r.lat, r.lng,
            r.is_open, r.open_hours, r.city
     from carts c join cart_items i on i.user_id = c.user_id
       join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
     where c.user_id = $1 order by d.name`,
    [user.id],
  );
  return rows;
}

export async function viewCart(db: Db, user: Diner) {
  const rows = await readCart(db, user);
  const total = rows.reduce((sum, x) => sum + x.price * x.quantity, 0);
  return {
    restaurantId: rows[0]?.restaurant_id ?? null,
    restaurant: rows[0]?.restaurant ?? null,
    items: rows.map((x) => ({ dishId: x.dish_id, name: x.dish, quantity: x.quantity, price: x.price, lineTotal: x.price * x.quantity })),
    total,
    etaMinutes: rows.length ? etaMinutes(Math.max(...rows.map((x) => x.prep_minutes)), rows[0], user) : null,
    overBudget: total > user.budget,
  };
}

export async function addToCart(db: Db, user: Diner, input: unknown, now: Date) {
  const { dishId, quantity, replaceCart } = addSchema.parse(input);
  const dish = (await db.query(
    `select d.*, r.city, r.is_open, r.open_hours from dishes d join restaurants r on r.id = d.restaurant_id where d.id = $1`,
    [dishId],
  )).rows[0];
  if (!dish || dish.city !== user.city) throw new HttpError(404, 'Dish not available in your city');
  const problem = violation(user, dish);
  if (problem) throw new HttpError(422, problem);
  if (!isOpen(dish, now)) throw new HttpError(409, 'Restaurant is closed');

  const current = await readCart(db, user);
  const other = current.length > 0 && current[0].restaurant_id !== dish.restaurant_id;
  if (other && !replaceCart) throw new HttpError(409, `Cart has items from ${current[0].restaurant}. Set replaceCart to start a new one.`);
  if (other) await clearCart(db, user);
  const already = current.find((x) => x.dish_id === dishId)?.quantity ?? 0;
  if (!other && already + quantity > 20) throw new HttpError(422, 'At most 20 of one dish');

  await db.query('insert into carts (user_id) values ($1) on conflict do nothing', [user.id]);
  // Version bump and item change happen in one statement.
  const { rows } = await db.query(
    `with c as (update carts set version = version + 1, restaurant_id = $2 where user_id = $1 returning user_id)
     insert into cart_items (user_id, dish_id, quantity) select user_id, $3, $4 from c
     on conflict (user_id, dish_id) do update set quantity = cart_items.quantity + excluded.quantity returning dish_id`,
    [user.id, dish.restaurant_id, dishId, quantity],
  );
  if (!rows[0]) throw new HttpError(409, 'Cart changed, try again');
  return viewCart(db, user);
}

export async function setQuantity(db: Db, user: Diner, dishId: string, input: unknown) {
  const { quantity } = quantitySchema.parse(input);
  if (!(await readCart(db, user)).some((x) => x.dish_id === dishId)) throw new HttpError(404, 'Dish is not in the cart');
  await db.query('update carts set version = version + 1 where user_id = $1', [user.id]);
  if (quantity === 0) await db.query('delete from cart_items where user_id = $1 and dish_id = $2', [user.id, dishId]);
  else await db.query('update cart_items set quantity = $3 where user_id = $1 and dish_id = $2', [user.id, dishId, quantity]);
  return viewCart(db, user);
}

export async function clearCart(db: Db, user: Diner) {
  await db.query('update carts set version = version + 1, restaurant_id = null where user_id = $1', [user.id]);
  await db.query('delete from cart_items where user_id = $1', [user.id]);
}
