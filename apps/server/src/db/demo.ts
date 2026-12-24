import { createUser } from '../auth/service.ts';
import type { Db } from './client.ts';

// Public test logins, listed in the README.
export async function seedDemoUsers(db: Db) {
  const demos = [
    ['veg@twiggy.demo', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500, address: 'Demo address, Indiranagar' }],
    ['jain@twiggy.demo', { diet: 'jain', allergens: [], city: 'Pune', budget: 600, address: 'Demo address, Kothrud' }],
  ] as const;
  for (const [email, profile] of demos) {
    const found = await db.query('select 1 from users where email = $1', [email]);
    if (!found.rows.length) await createUser(db, { ...profile, allergens: [...profile.allergens] }, email, 'twiggy-demo-123');
  }
}
