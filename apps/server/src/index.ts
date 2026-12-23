import { createApp } from './app.ts';
import { createDb } from './db/client.ts';
import { seed } from './db/seed.ts';

const url = process.env.DATABASE_URL;
const db = createDb(url, url ? undefined : '.pglite');
await seed(db); // idempotent: creates missing tables and data

const port = Number(process.env.PORT ?? 4000);
createApp(db).listen(port, () => console.log(`Twiggy API on http://localhost:${port}`));
