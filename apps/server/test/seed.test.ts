import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/db/client.ts';
import { seed } from '../src/db/seed.ts';

test('seed loads the dataset and can run twice', async () => {
  const db = createDb();
  await seed(db);
  await seed(db);
  const { rows } = await db.query(`select
    (select count(*)::int from restaurants) as r,
    (select count(*)::int from dishes) as d,
    (select count(*)::int from restaurants where not is_open) as closed,
    (select allergens from dishes where name like 'Peanut Chikki%' limit 1) as a`);
  assert.deepEqual(rows[0], { r: 120, d: 3000, closed: 9, a: ['peanut'] });
  await db.close();
});
