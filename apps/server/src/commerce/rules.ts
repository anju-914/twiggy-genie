// Safety and delivery rules, shared by REST now and by the MCP tools.
export interface Diner { id: string; diet: string; allergens: string[]; city: string; lat: number; lng: number; budget: number }
export interface Food { name: string; veg_type: string; jain_friendly: boolean; allergens: string[] }

export const HIGH_VALUE = 2000;
const SPEED_KMH = 25;

export function violation(user: Diner, dish: Food): string | null {
  const hit = dish.allergens.filter((a) => user.allergens.includes(a));
  if (hit.length) return `${dish.name} contains your allergen: ${hit.join(', ')}`;
  const ok =
    user.diet === 'nonveg' ||
    (user.diet === 'veg' && dish.veg_type === 'veg') ||
    (user.diet === 'jain' && dish.veg_type === 'veg' && dish.jain_friendly) ||
    (user.diet === 'eggetarian' && dish.veg_type !== 'nonveg');
  return ok ? null : `${dish.name} is not allowed on a ${user.diet} diet`;
}

export function isOpen(r: { is_open: boolean; open_hours: string }, now: Date) {
  if (!r.is_open) return false;
  const [from, to] = r.open_hours.split('-').map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
  const ist = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
  return from < to ? ist >= from && ist < to : ist >= from || ist < to; // second case crosses midnight
}

// Haversine distance turned into travel time, added to preparation time.
export function etaMinutes(prep: number, from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(to.lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(h));
  return Math.ceil(prep + (km / SPEED_KMH) * 60);
}
