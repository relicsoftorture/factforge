import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { createSettings } from '../server/settings.ts';
import { seedDemo } from '../server/demo.ts';

const fresh = () => { const dir = mkdtempSync(join(tmpdir(), 'mc-')), db = openDb(join(dir, 'a.db')); return { db, settings: createSettings(db, dir) }; };
const n = (db: ReturnType<typeof openDb>, sql: string) => db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${sql}`)!.n;

test('the demo shows every category and follows the app\'s own rules', () => {
  const { db, settings } = fresh(); seedDemo(db, settings, Date.now());
  for (const c of ['trends', 'clips', 'campaigns']) assert.ok(n(db, `videos WHERE category = '${c}' AND status = 'published'`) > 10, c);
  assert.equal(n(db, 'videos WHERE moment_id IS NOT NULL'), n(db, '(SELECT DISTINCT moment_id FROM videos WHERE moment_id IS NOT NULL)'), 'a moment is used once');
  assert.equal(n(db, 'videos x JOIN moments m ON m.id = x.moment_id JOIN vods v ON v.id = m.vod_id JOIN sources s ON s.id = v.source_id WHERE s.allowed = 0'), 0);
  assert.equal(n(db, "videos v JOIN channels c ON c.id = v.channel_id WHERE v.category != 'other' AND c.categories NOT LIKE '%' || v.category || '%'"), 0, 'channels only post what they are connected to');
  assert.ok(n(db, "videos WHERE category = 'long' AND status = 'published'") >= 10); assert.ok(n(db, 'offers') > 0 && n(db, 'income') > 0);
  assert.equal(n(db, "videos WHERE category = 'long' AND trend_id IS NOT NULL"), n(db, "(SELECT DISTINCT trend_id FROM videos WHERE category = 'long')"), 'a topic becomes a long video once');
  assert.equal(n(db, "videos v LEFT JOIN videos p ON p.id = v.parent_id WHERE v.category = 'long' AND (p.id IS NULL OR p.channel_id != v.channel_id OR p.published_at >= v.publish_at)"), 0, 'each long video follows a Short of the same channel');
  assert.equal(n(db, 'moments m JOIN vods v ON v.id = m.vod_id WHERE m."end" > v.seconds OR m."end" - m.start > 59'), 0);
});
test('a demo left over from an earlier version is rebuilt', () => {
  const { db, settings } = fresh(); db.insert('channels', { name: 'Old', created_at: 'x' }); db.insert('sources', { kind: 'youtube', name: 'Old', url: 'u', ext_id: 'x', created_at: 'x' }); seedDemo(db, settings, Date.now());
  assert.equal(n(db, "channels WHERE name = 'Old'"), 0); assert.equal(n(db, 'channels'), 6); assert.ok(n(db, 'offers') > 0);
});
