// Rules read from what the user types. They can only make the profile stricter.
import type { Diner } from '../commerce/rules.ts';

const WORDS: Record<string, string[]> = {
  peanut: ['peanut', 'peanuts', 'groundnut', 'moongfali'],
  tree_nut: ['tree nut', 'tree nuts', 'cashew', 'cashews', 'almond', 'almonds', 'kaju', 'nuts'],
  dairy: ['dairy', 'milk', 'lactose'],
  gluten: ['gluten', 'wheat'],
  soy: ['soy', 'soya'],
  egg: ['egg', 'eggs', 'anda'],
  shellfish: ['shellfish', 'prawn', 'prawns', 'shrimp'],
};
const STRICTNESS = ['nonveg', 'eggetarian', 'veg', 'jain'];

export interface Limits { diet?: string; allergens: string[] }

export function readLimits(message: string, previous: Limits): Limits {
  const text = message.toLowerCase();
  const allergens = new Set(previous.allergens);
  // Whole lists count: "no peanuts or soy", "soy and nuts allergy", "peanut aur dairy nahi".
  const any = `(?:${Object.values(WORDS).flat().join('|')})`;
  const list = `${any}(?:\\s*(?:,|and|or|aur|&|\\/)\\s*(?:no\\s+)?${any})*`;
  const pattern = new RegExp(
    `\\b(?:no|without|allergic to|allergy to|avoid)\\s+(?:any\\s+)?(${list})\\b|\\b(${list})[ -](?:allergy|allergies|free|nahi)\\b`,
    'g',
  );
  // Hinglish: "peanut se allergy hai", "mujhe soy aur dairy se allergy"
  const hinglish = new RegExp(`\\b(${list})\\s+(?:se|ki)\\s+(?:allergy|problem|dikkat)\\b`, 'g');
  for (const match of [...text.matchAll(pattern), ...text.matchAll(hinglish)]) {
    const found = match[1] ?? match[2];
    for (const [allergen, words] of Object.entries(WORDS)) {
      if (new RegExp(`\\b(?:${words.join('|')})\\b`).test(found)) allergens.add(allergen);
    }
  }
  const said = /\bjain\b/.test(text) ? 'jain' : /\b(vegetarian|pure veg|i am veg|i'm veg)\b/.test(text) ? 'veg' : undefined;
  return { diet: stricter(previous.diet, said), allergens: [...allergens] };
}

function stricter(a?: string, b?: string) {
  if (!a || !b) return a ?? b;
  return STRICTNESS.indexOf(a) > STRICTNESS.indexOf(b) ? a : b;
}

export const applyLimits = (user: Diner, limits: Limits): Diner => ({
  ...user,
  diet: stricter(user.diet, limits.diet)!,
  allergens: [...new Set([...user.allergens, ...limits.allergens])],
});

// Only a clear, standalone yes counts. "yes but make it two" does not.
export function isYes(message: string) {
  const text = message.toLowerCase().replace(/[.!,]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(yes|y|yep|yeah|confirm|confirmed|haan|han|ha|ji haan)( please| confirm| place it| place the order| place order| order it| go ahead| kar do| karo)?$|^(please )?(confirm order|place it|place the order|place order|go ahead|order kar do)$/.test(text);
}
