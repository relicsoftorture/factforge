import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { renderSamples, seedDemo } from './demo.ts';

const demo = process.argv.includes('--demo');
const port = Number(process.env.PORT ?? 4600), host = process.env.HOST ?? '127.0.0.1', password = process.env.MC_PASSWORD || undefined;
if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !password) {
  console.error('Set MC_PASSWORD before opening the app to other computers.');
  process.exit(1);
}
const dataDir = resolve(process.env.DATA_DIR ?? 'data', demo ? 'demo' : 'live');
mkdirSync(dataDir, { recursive: true, mode: 0o700 });

const { app, db, settings, engine, previews } = await createApp({ dataDir, port, demo, password, publicUrl: process.env.PUBLIC_URL });
await app.listen({ port, host });
if (demo) { seedDemo(db, settings, Date.now()); void renderSamples(db, dataDir); }
else {
  engine.recover();
  previews.recover();
  engine.tick();
  setInterval(engine.tick, 60_000);
}

console.log(`Master Control${demo ? ' (demo data)' : ''} is running at http://localhost:${port}`);
