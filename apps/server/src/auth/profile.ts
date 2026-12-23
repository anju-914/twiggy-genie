import { z } from 'zod';

const CITIES = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune'];
const ALLERGENS = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'];
const ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru', 'new delhi': 'Delhi', bombay: 'Mumbai',
  milk: 'dairy', eggs: 'egg', peanuts: 'peanut', nut: 'tree_nut', nuts: 'tree_nut', tree_nuts: 'tree_nut',
};

const city = z.string().transform((v, ctx) => {
  const key = v.trim().toLowerCase();
  const found = CITIES.find((c) => c.toLowerCase() === key) ?? ALIASES[key];
  if (found && CITIES.includes(found)) return found;
  ctx.addIssue({ code: 'custom', message: `city must be one of ${CITIES.join(', ')}` });
  return z.NEVER;
});

// Unknown allergens are rejected: silently dropping one would be unsafe.
const allergen = z.string().transform((v, ctx) => {
  const key = v.trim().toLowerCase().replace(/[ -]+/g, '_');
  const name = ALIASES[key] ?? key;
  if (ALLERGENS.includes(name)) return name;
  ctx.addIssue({ code: 'custom', message: `allergen must be one of ${ALLERGENS.join(', ')}` });
  return z.NEVER;
});

export const profileSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(allergen).transform((a) => [...new Set(a)]),
  city,
  budget: z.number().int().positive().max(100000),
  address: z.string().trim().max(300).optional(),
});

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(128),
});

export type Profile = z.infer<typeof profileSchema>;
