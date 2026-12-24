import { createApp } from './app.ts';
import { advanceOrders } from './commerce/orders.ts';
import { createDb } from './db/client.ts';
import { seedDemoUsers } from './db/demo.ts';
import { seed } from './db/seed.ts';

const url = process.env.DATABASE_URL;
const db = createDb(url, url ? undefined : '.pglite');
await seed(db); // idempotent: creates missing tables and data
await seedDemoUsers(db);

const port = Number(process.env.PORT ?? 4000);
createApp(db).listen(port, () => console.log(`Twiggy API on http://localhost:${port}`));

const stepMs = Number(process.env.SIM_STEP_SECONDS ?? 20) * 1000;
setInterval(() => advanceOrders(db, new Date(), stepMs).catch(console.error), 2000);
