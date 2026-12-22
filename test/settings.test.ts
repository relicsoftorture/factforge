import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { createSettings } from '../server/settings.ts';

const setup = () => { const dir = mkdtempSync(join(tmpdir(), 'mc-')); const db = openDb(join(dir, 'a.db')); return { dir, db, s: createSettings(db, dir) }; };

test('secrets are encrypted on disk and never shown', () => {
  const { db, s } = setup();
  s.save({ anthropicKey: 'sk-ant-secret-value' });
  const row = db.get<{ value: string }>("SELECT value FROM settings WHERE key='anthropicKey'")!;
  assert.ok(!row.value.includes('secret-value'));
  assert.equal(s.get().anthropicKey, 'sk-ant-secret-value');
  assert.equal(s.visible().anthropicKey, true);
});
test('the key file is readable by the owner only', { skip: process.platform === 'win32' }, () => {
  const { dir, s } = setup(); s.encrypt('x');
  assert.equal(statSync(join(dir, 'key')).mode & 0o777, 0o600);
});
test('a tampered secret is refused', () => {
  const { s } = setup(); const c = s.encrypt('hello');
  assert.throws(() => s.decrypt(c.slice(0, -4) + 'AAAA'));
});
test('unknown or invalid settings are rejected', () => {
  const { s } = setup();
  assert.throws(() => s.save({ nope: 1 } as never));
  assert.throws(() => s.save({ rpm: -1 }));
});
test('autopilot starts off', () => assert.equal(setup().s.get().autopilot, false));
