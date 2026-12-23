import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { HttpError } from '../errors.ts';
import { etaMinutes, isOpen, violation, type Diner } from './rules.ts';

const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const num = z.coerce.number();

export const searchSchema = z.object({
  query: z.string().trim().max(80).optional().describe('text in dish name'),
  cuisine: z.string().trim().max(40).optional(),
  veg: flag.optional(),
  maxPrice: num.positive().optional(),
  minRating: num.min(0).max(5).optional(),
  maxEtaMinutes: num.positive().optional(),
  minSpice: num.int().optional(),
  maxSpice: num.int().optional(),
  limit: num.int().min(1).max(20).default(8),
});

// The description column is never selected: it is untrusted text.
const RESTAURANT = 'id, name, city, cuisine, lat, lng, rating, open_hours, is_open';

// Open restaurants in the user's city, each with only the dishes this user can safely eat.
export async function search(db: Db, user: Diner, input: unknown, now: Date) {
  const f = searchSchema.parse(input);
  const restaurants = (await db.query(`select ${RESTAURANT} from restaurants where city = $1`, [user.city])).rows
    .filter((r) => isOpen(r, now))
    .filter((r) => !f.cuisine || r.cuisine.toLowerCase() === f.cuisine.toLowerCase())
    .filter((r) => f.minRating === undefined || r.rating >= f.minRating);
  const dishes = (await db.query(
    'select d.* from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1 order by d.rating desc, d.price',
    [user.city],
  )).rows;

  return restaurants
    .map((r) => {
      const matches = dishes
        .filter((d) => d.restaurant_id === r.id && !violation(user, d))
        .filter((d) => !f.query || d.name.toLowerCase().includes(f.query.toLowerCase()))
        .filter((d) => !f.veg || d.veg_type === 'veg')
        .filter((d) => f.maxPrice === undefined || d.price <= f.maxPrice)
        .filter((d) => f.minSpice === undefined || d.spice_level >= f.minSpice)
        .filter((d) => f.maxSpice === undefined || d.spice_level <= f.maxSpice)
        .map((d) => ({
          dishId: d.id, name: d.name, price: d.price, spiceLevel: d.spice_level, rating: d.rating,
          etaMinutes: etaMinutes(d.prep_minutes, r, user),
        }))
        .filter((d) => f.maxEtaMinutes === undefined || d.etaMinutes <= f.maxEtaMinutes);
      return { restaurantId: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, matchCount: matches.length, dishes: matches.slice(0, 5) };
    })
    .filter((r) => r.matchCount > 0)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, f.limit);
}

export async function menu(db: Db, user: Diner, restaurantId: string, now: Date) {
  const r = (await db.query(`select ${RESTAURANT} from restaurants where id = $1 and city = $2`, [restaurantId, user.city])).rows[0];
  if (!r) throw new HttpError(404, 'Restaurant not found in your city');
  const all = (await db.query('select * from dishes where restaurant_id = $1 order by name', [r.id])).rows;
  const safe = all.filter((d) => !violation(user, d));
  return {
    restaurantId: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, isOpen: isOpen(r, now),
    hiddenForYourProfile: all.length - safe.length,
    dishes: safe.map((d) => ({
      dishId: d.id, name: d.name, price: d.price, spiceLevel: d.spice_level, rating: d.rating,
      etaMinutes: etaMinutes(d.prep_minutes, r, user),
    })),
  };
}
