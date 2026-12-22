import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';

test('a database from the first version opens with its data and sensible categories', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'mc-')), 'a.db'), old = new DatabaseSync(path);
  old.exec(readFileSync(new URL('./old-schema.sql', import.meta.url), 'utf8'));
  old.exec(`INSERT INTO channels (name, role, created_at) VALUES ('Lab', 'lab', 'x'), ('Grow', 'growth', 'x');
    INSERT INTO campaigns (source, name, status, created_at) VALUES ('p', 'C', 'accepted', 'x');
    INSERT INTO videos (channel_id, status, choices, campaign_id, note, created_at) VALUES (1, 'published', '{"format":"Explainer"}', NULL, NULL, 'x'), (2, 'published', '{}', 1, NULL, 'x'), (2, 'published', '{}', NULL, 'Posted outside this app', 'x');`);
  old.close();
  for (let i = 0; i < 2; i++) { // opening twice must change nothing more
    const db = openDb(path);
    assert.equal(db.get<{kids:number}>("SELECT kids FROM videos WHERE visibility IS NULL AND local_only=0")?.kids,0);
    assert.equal(db.get<{export_only:number}>("SELECT export_only FROM channels")?.export_only,0);
    assert.deepEqual(db.all<{ categories: string }>('SELECT categories FROM channels').map((c) => c.categories), ['["trends"]', '["trends","campaigns"]']);
    assert.deepEqual(db.all<{ category: string }>('SELECT category FROM videos').map((v) => v.category), ['trends', 'campaigns', 'other']);
    assert.equal(db.get<{ voice: string }>('SELECT voice FROM channels')!.voice, ''); assert.equal(db.get<{ parent_id: null }>('SELECT parent_id, offer_id, related_at FROM videos')!.parent_id, null);
    assert.deepEqual([db.all('SELECT * FROM offers').length, db.all('SELECT * FROM income').length], [0, 0]);
    db.close();
  }
});
