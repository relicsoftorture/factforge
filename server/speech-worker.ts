/* Runs the speech models in their own process, so a crash or their memory never touches the app. */
import { readFileSync } from 'node:fs';

type Job = { id: number; cache: string } & ({ kind: 'say'; text: string; voice: string; file: string } | { kind: 'hear'; file: string });
const VOICE = 'onnx-community/Kokoro-82M-v1.0-ONNX', EARS = 'onnx-community/whisper-small_timestamped', RATE = 16_000;

let voice: Promise<import('kokoro-js').KokoroTTS> | undefined, ears: Promise<(pcm: Float32Array, o: object) => Promise<{ chunks?: { text: string; timestamp: [number, number | null] }[] }>> | undefined;

async function say(j: Extract<Job, { kind: 'say' }>) {
  const { KokoroTTS } = await import('kokoro-js'), { env, RawAudio } = await import('@huggingface/transformers');
  env.cacheDir = j.cache;
  const tts = await (voice ??= KokoroTTS.from_pretrained(VOICE, { dtype: 'q8', device: 'cpu' }));
  // The model stops listening after about 500 sounds, so long lines go in as separate sentences.
  const parts = j.text.length < 280 ? [j.text] : j.text.match(/[^.!?;]+[.!?;]*\s*/g) ?? [j.text], sounds: Float32Array[] = []; let rate = 24_000;
  for (const p of parts) { const a = await tts.generate(p.trim(), { voice: j.voice as 'af_heart' }); sounds.push(a.audio); rate = a.sampling_rate; }
  const all = new Float32Array(sounds.reduce((n, x) => n + x.length, 0)); let at = 0;
  for (const x of sounds) { all.set(x, at); at += x.length; }
  await new RawAudio(all, rate).save(j.file);
}
async function hear(j: Extract<Job, { kind: 'hear' }>) {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = j.cache;
  const listen = await (ears ??= pipeline('automatic-speech-recognition', EARS, { dtype: 'q8', device: 'cpu' }) as unknown as NonNullable<typeof ears>);
  const raw = readFileSync(j.file), pcm = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  // Over silence the model invents phrases, so near-silent pieces are not sent to it.
  if (Math.sqrt(pcm.reduce((n, x) => n + x * x, 0) / Math.max(1, pcm.length)) < 0.003) return [];
  const { chunks = [] } = await listen(pcm, { return_timestamps: 'word' });
  return chunks.map((c) => ({ text: c.text, start: c.timestamp[0], end: c.timestamp[1] ?? Math.min(pcm.length / RATE, c.timestamp[0] + 0.4) }));
}

let queue = Promise.resolve();
process.on('message', (j: Job) => {
  queue = queue.then(async () => {
    try { process.send!({ id: j.id, value: j.kind === 'say' ? await say(j) : await hear(j) }); }
    catch (e) { if (j.kind === 'say') voice = undefined; else ears = undefined; process.send!({ id: j.id, error: (e as Error).message }); }
  });
});
process.on('disconnect', () => process.exit(0));
