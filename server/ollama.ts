import { totalmem } from 'node:os';

/** Something on this computer is not running or not downloaded yet. The work can wait; it has not failed. */
export class NotReady extends Error {}

export interface LocalStatus { running: boolean; ready: boolean; model: string; pulling: number | null; problem: string | null }
export interface Turn { role: 'user' | 'assistant'; content: string }
export type Ollama = ReturnType<typeof createOllama>;

/** Apache 2.0 models, picked so the model and everything else on the computer still fit in memory. */
export function pickModel(memory = totalmem()): string {
  const gb = memory / 1024 ** 3;
  return gb >= 14 ? 'qwen3.5:9b' : gb >= 7 ? 'qwen3.5:4b' : 'qwen3.5:2b';
}
export const MODEL_SIZE: Record<string, string> = { 'qwen3.5:9b': '6.6 GB', 'qwen3.5:4b': '3.3 GB' };

/** Talks to Ollama, a free program that runs language models on this computer. */
export function createOllama(o: { url: () => string; model: () => string }) {
  let running = false, ready = false, pulling: number | null = null, problem: string | null = null;
  const off = (e: unknown) => new NotReady(`The free writer is not running. Start Ollama. (${(e as Error).message})`);

  async function post(path: string, body: object, minutes: number): Promise<Response> {
    let res: Response;
    try { res = await fetch(`${o.url()}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(minutes * 60_000) }); }
    catch (e) { running = ready = false; throw off(e); }
    if (res.ok) return res;
    const { error = `status ${res.status}` } = await res.json().catch(() => ({})) as { error?: string };
    if (res.status === 404) { ready = false; throw new NotReady(`The writing model ${o.model()} is not downloaded yet.`); }
    throw new Error(`Ollama answered: ${error}`);
  }
  async function* lines(res: Response): AsyncGenerator<Record<string, any>> {
    let rest = ''; const text = new TextDecoder();
    for await (const chunk of res.body!) {
      const parts = (rest + text.decode(chunk, { stream: true })).split('\n'); rest = parts.pop()!;
      for (const p of parts) if (p.trim()) yield JSON.parse(p);
    }
    if (rest.trim()) yield JSON.parse(rest);
  }

  async function check(): Promise<void> {
    try {
      const res = await fetch(`${o.url()}/api/tags`, { signal: AbortSignal.timeout(5_000) });
      const { models = [] } = await res.json() as { models?: { name: string }[] }, want = o.model();
      running = true; ready = models.some((m) => m.name === want || m.name === `${want}:latest`);
      if (ready) problem = null;
    } catch { running = ready = false; }
  }

  return {
    check,
    status: (): LocalStatus => ({ running, ready, model: o.model(), pulling, problem }),
    async pull(): Promise<void> {
      if (pulling !== null) return;
      pulling = 0; problem = null;
      try {
        for await (const l of lines(await post('/api/pull', { model: o.model() }, 12 * 60))) {
          if (l.error) throw new Error(l.error);
          if (l.total) pulling = (l.completed ?? 0) / l.total;
        }
      } catch (e) { problem = (e as Error).message; throw e; } finally { pulling = null; }
      await check();
    },
    /** One answer as text, held to the schema while it is being written. Streamed, because a slow computer may need minutes. */
    async ask(system: string, turns: Turn[], schema: object): Promise<string> {
      const res = await post('/api/chat', { model: o.model(), stream: true, think: false, format: schema, options: { temperature: 0.7, num_ctx: 16_384, num_predict: 6_000 }, messages: [{ role: 'system', content: system }, ...turns] }, 30);
      let out = '';
      for await (const l of lines(res)) { if (l.error) throw new Error(`Ollama answered: ${l.error}`); out += l.message?.content ?? ''; }
      return out;
    },
  };
}
