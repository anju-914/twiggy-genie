import { createApp } from './src/app.ts';
import { createDb } from './src/db/client.ts';
import { seed } from './src/db/seed.ts';
const db = createDb(); await seed(db);
createApp(db, () => new Date('2026-12-24T09:00:00Z'), async (_r, on) => { on('What would you like?'); return { parts: [{ text: 'What would you like?' }], inputTokens: 100, outputTokens: 10 }; }).listen(4999, () => console.log('up'));
