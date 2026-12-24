import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Db } from './db.ts';
import { defaultRules } from './campaigns.ts';

const secret = z.string().trim().max(500);
const shape = {
  googleClientId: secret, googleClientSecret: secret, anthropicKey: secret, elevenLabsKey: secret, pexelsKey: secret, pixabayKey: secret,
  /** Read public stream facts: comments, chapters, and clips made by viewers. */
  googleApiKey: secret, twitchClientId: secret, twitchClientSecret: secret,
  /** Discord webhook or ntfy topic that receives to-dos and problems. */
  notifyUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ })]),
  /** Lets a feed you control post campaigns to /api/intake. */
  intakeToken: secret,
  autopilot: z.boolean(),
  /** On: nothing that bills money is ever called, even when its key is saved. */
  zeroCost: z.boolean(),
  /** The program that runs the free writer. Empty model means "pick one that fits this computer". */
  ollamaUrl: z.url({ protocol: /^https?$/ }).transform((u) => u.replace(/\/$/, '')),
  localModel: z.string().trim().regex(/^[\w.:/-]*$/).max(100),
  voiceId: z.string().trim().regex(/^\w*$/).max(60),
  rpm: z.number().positive().max(100),
  subValue: z.number().min(0).max(10),
  claudeDailyBudget: z.number().min(0).max(1000),
  maxPostsPerDay: z.number().int().min(0).max(60),
  /** Long videos per channel per week, and what 1,000 views of one are assumed to pay until a channel earns. */
  longPerWeek: z.number().int().min(0).max(3),
  /** Long videos wait for a person even on autopilot: nine minutes leave a lot of room for mistakes. */
  visualScan:z.boolean(),
  autoShorts: z.boolean(),
  reviewLong: z.boolean(),
  longRpm: z.number().positive().max(200),
  submitWithinMinutes: z.number().int().min(5).max(10_080),
  blockedTopics: z.array(z.string().trim().min(1).max(60)).max(200),
  campaignRules: z.object({
    autoAccept: z.boolean(), minRate: z.number().min(0), minBudgetLeft: z.number().min(0), maxMinViews: z.number().min(0),
    maxOpen: z.number().int().min(0).max(100), blockedWords: z.array(z.string().trim().min(1).max(60)).max(200),
  }),
  playbook: z.array(z.string().max(400)).max(12),
  /** Suggestions on the Money page that you ticked off. */
  doneMoves: z.array(z.string().max(40)).max(40),
};
const Schema = z.strictObject(shape);
export type Settings = z.infer<typeof Schema>;
const SECRETS = ['googleClientId', 'googleClientSecret', 'anthropicKey', 'elevenLabsKey', 'pexelsKey', 'pixabayKey', 'googleApiKey', 'twitchClientId', 'twitchClientSecret', 'notifyUrl', 'intakeToken'] as const;

const defaults: Settings = {
  googleClientId: '', googleClientSecret: '', anthropicKey: '', elevenLabsKey: '', pexelsKey: '', pixabayKey: '', googleApiKey: '', twitchClientId: '', twitchClientSecret: '', notifyUrl: '', intakeToken: '',
  autopilot: false, zeroCost: true, ollamaUrl: 'http://127.0.0.1:11434', localModel: '', voiceId: '21m00Tcm4TlvDq8ikWAM', rpm: 0.05, subValue: 0.02, claudeDailyBudget: 3, maxPostsPerDay: 18, longPerWeek: 1, reviewLong: true, autoShorts: false, visualScan:false, longRpm: 2.5, submitWithinMinutes: 30,
  blockedTopics: ['election', 'politics', 'war', 'suicide', 'medical advice', 'investment advice', 'for kids', 'celebrity gossip', 'crime victim'],
  campaignRules: defaultRules, playbook: [], doneMoves: [],
};

/** Paid services run only when you have switched zero cost off and saved a key. */
export const usesClaude = (s: Settings): boolean => !s.zeroCost && Boolean(s.anthropicKey);

export type SettingsStore = ReturnType<typeof createSettings>;

export function createSettings(db: Db, dir: string) {
  const keyFile = join(dir, 'key');
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
  const key = readFileSync(keyFile);

  function encrypt(text: string): string {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  }
  function decrypt(packed: string): string {
    const b = Buffer.from(packed, 'base64'), d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  }
  const isSecret = (k: string) => (SECRETS as readonly string[]).includes(k);

  function get(): Settings {
    const out: Record<string, unknown> = { ...defaults };
    for (const { key: k, value } of db.all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
      out[k] = JSON.parse(isSecret(k) ? decrypt(value) : value);
    }
    return out as Settings;
  }
  function save(patch: Partial<Settings>): void {
    const clean = Schema.partial().parse(patch);
    for (const [k, v] of Object.entries(clean)) {
      const json = JSON.stringify(v);
      db.run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, isSecret(k) ? encrypt(json) : json);
    }
  }
  /** Safe for the browser: secrets become true or false. */
  function visible() {
    const s = get();
    return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, isSecret(k) ? Boolean(v) : v])) as Omit<Settings, (typeof SECRETS)[number]> & Record<(typeof SECRETS)[number], boolean>;
  }
  return { get, save, visible, encrypt, decrypt };
}
