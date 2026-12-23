import type { Db } from '../db/client.ts';
import { HttpError } from '../errors.ts';
import { hashPassword, hashToken, newToken, verifyPassword } from './crypto.ts';
import type { Profile } from './profile.ts';

const PUBLIC = 'id, email, diet, allergens, city, address, lat, lng, budget';

// No street-level location is collected, so a user sits at the centre of their city's restaurants.
async function cityCentre(db: Db, city: string) {
  const { rows } = await db.query('select avg(lat) as lat, avg(lng) as lng from restaurants where city = $1', [city]);
  return rows[0] as { lat: number; lng: number };
}

export async function createUser(db: Db, profile: Profile, email: string, password?: string) {
  const { lat, lng } = await cityCentre(db, profile.city);
  const { rows } = await db.query<{ id: string }>(
    `insert into users (email, password_hash, diet, allergens, city, address, lat, lng, budget)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (email) do nothing returning id`,
    [email, password ? await hashPassword(password) : null, profile.diet, profile.allergens,
      profile.city, profile.address ?? null, lat, lng, profile.budget],
  );
  if (!rows[0]) throw new HttpError(409, 'Email already registered');
  return rows[0].id;
}

export async function issueToken(db: Db, userId: string) {
  const token = newToken();
  await db.query('insert into api_tokens (token_hash, user_id) values ($1, $2)', [hashToken(token), userId]);
  return token;
}

export async function login(db: Db, email: string, password: string) {
  const { rows } = await db.query('select id, password_hash from users where email = $1', [email]);
  const user = rows[0];
  if (!user?.password_hash || !(await verifyPassword(password, user.password_hash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  return issueToken(db, user.id);
}

// Used by the REST API now and by the MCP endpoint next.
export async function userFromToken(db: Db, token: string) {
  const { rows } = await db.query(
    `select ${PUBLIC} from users where id =
       (select user_id from api_tokens where token_hash = $1 and expires_at > now())`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function updateProfile(db: Db, userId: string, profile: Profile) {
  const { lat, lng } = await cityCentre(db, profile.city);
  const { rows } = await db.query(
    `update users set diet=$2, allergens=$3, city=$4, address=coalesce($5, address), lat=$6, lng=$7, budget=$8
     where id=$1 returning ${PUBLIC}`,
    [userId, profile.diet, profile.allergens, profile.city, profile.address ?? null, lat, lng, profile.budget],
  );
  return rows[0];
}
