import { fork, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import type { Word } from './moments.ts';
import { NotReady } from './ollama.ts';

export interface Speech {
  /** False when the optional speech packages were not installed. */
  installed(): boolean;
  say(text: string, voice: string, file: string): Promise<void>;
  /** Words in a raw 16 kHz mono file of at most 28 seconds. */
  hear(file: string): Promise<Word[]>;
}

export { VOICES, voiceFor } from './voices.ts';

const IDLE = 3 * 60_000, LIMIT = 20 * 60_000; // the first use also downloads the model

export function createSpeech(dataDir: string): Speech {
  let child: ChildProcess | undefined, next = 1, idle: NodeJS.Timeout | undefined;
  const waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void }>();
  function stop(why: string) {
    child?.removeAllListeners(); child?.kill(); child = undefined;
    for (const w of waiting.values()) w.fail(new Error(why)); waiting.clear();
  }
  function start(): ChildProcess {
    if (child) return child;
    child = fork(join(import.meta.dirname, 'speech-worker.ts'), [], { execArgv: ['--disable-warning=ExperimentalWarning'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    child.on('message', (m: { id: number; value?: unknown; error?: string }) => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.fail(/fetch failed|ENOTFOUND|ECONN|network/i.test(m.error) ? new NotReady('The free voice needs the internet once, to download its model.') : new Error(`Free speech tools: ${m.error}`)); else w?.done(m.value); });
    child.unref(); child.channel?.unref(); // an idle helper must not keep the app from closing
    child.on('exit', () => stop('The free speech tools stopped unexpectedly.'));
    return child;
  }
  async function run(job: object): Promise<any> {
    clearTimeout(idle);
    const id = next++, limit = setTimeout(() => stop('The free speech tools took too long.'), LIMIT);
    try { return await new Promise((done, fail) => { waiting.set(id, { done, fail }); start().send({ id, cache: join(dataDir, '..', 'models'), ...job }); }); }
    finally { clearTimeout(limit); if (!waiting.size) { idle = setTimeout(() => stop(''), IDLE); idle.unref(); } } // gives the memory back
  }
  return {
    installed: () => { try { import.meta.resolve('kokoro-js'); import.meta.resolve('@huggingface/transformers'); return true; } catch { return false; } },
    say: (text, voice, file) => run({ kind: 'say', text, voice, file }),
    hear: (file) => run({ kind: 'hear', file }),
  };
}
