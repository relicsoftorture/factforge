/** Kokoro's best-rated English voices, in the order channels receive them. */
export const VOICES: Record<string, string> = {
  af_heart: 'Heart, American woman', am_michael: 'Michael, American man', bf_emma: 'Emma, British woman', am_fenrir: 'Fenrir, deep American man', af_bella: 'Bella, lively American woman', bm_george: 'George, British man',
};
export const voiceFor = (c: { voice: string; color: number }): string => (c.voice in VOICES ? c.voice : Object.keys(VOICES)[c.color % 6]);
