import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createDb, type Db } from './client.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

export async function seed(db: Db) {
  await db.exec(read('./schema.sql'));
  for (const table of ['restaurants', 'dishes']) {
    // one statement per table, safe to run again
    await db.query(
      `insert into ${table} select * from jsonb_populate_recordset(null::${table}, $1::jsonb)
       on conflict (id) do nothing`,
      [read(`../../../../data/${table}.json`)],
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = createDb(process.env.DATABASE_URL, process.env.DATABASE_URL ? undefined : '.pglite');
  await seed(db);
  await db.close();
  console.log('Seed complete');
}
