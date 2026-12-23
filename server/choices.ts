const CHOICES_SLOT = { 'Morning': '7', 'Midday': '12', 'Evening': '18', 'Late': '21' } as const;

/** Everything the learner is allowed to vary. The text is the instruction the writer receives. */
export const CHOICES = {
  format: {
    'Explainer': 'Explain one surprising mechanism clearly, cause to effect.',
    'Myth vs fact': 'State a common belief, then correct it and show why.',
    'Countdown': 'Count down three items, saving the strongest for last.',
    'Mini story': 'Tell one true, specific story with a turn in the middle.',
    'Comparison': 'Put two things side by side and give a clear verdict.',
    'How-to': 'Teach one useful thing the viewer can do today.',
  },
  hook: {
    'Question': 'Open with a question the viewer cannot answer yet.',
    'Bold claim': 'Open with a strong claim you can fully support.',
    'Surprising number': 'Open with a number that sounds wrong but is right.',
    'Common mistake': 'Open by naming a mistake most people make.',
    'Mid-action': 'Open in the middle of the moment, with no setup.',
  },
  length: { '15 seconds': '35 to 42 spoken words.', '30 seconds': '70 to 85 spoken words.', '45 seconds': '105 to 125 spoken words.' },
  slot: CHOICES_SLOT,
} as const;
/** What the learner may vary when it cuts a clip. The streamer is learned too, but those names come from your list. */
export const CLIP_CHOICES = {
  framing: { 'Whole picture': 'The full picture over a blurred copy.', 'Zoomed in': 'The middle of the picture fills the screen.' },
  lead: { 'Straight in': 'Start right at the moment.', 'With build-up': 'Start six seconds earlier.' },
  headline: {
    'Quote': 'Use the strongest words actually said in the transcript, in quotation marks.',
    'Question': 'Ask the question this moment answers, without giving the answer away.',
    'Plain': 'Say what happens in plain words.',
  },
  slot: CHOICES_SLOT,
} as const;
export const CLIP_DIMENSIONS = Object.keys(CLIP_CHOICES) as (keyof typeof CLIP_CHOICES)[];
export const clipArms = (d: keyof typeof CLIP_CHOICES): string[] => Object.keys(CLIP_CHOICES[d]);

export const CATEGORIES = ['trends', 'memes', 'clips', 'screen', 'campaigns', 'long'] as const;
export type Category = (typeof CATEGORIES)[number];
export const categoriesOf = (c: { categories: string }): Category[] => JSON.parse(c.categories) as Category[];

export type Dimension = keyof typeof CHOICES;
export const DIMENSIONS = Object.keys(CHOICES) as Dimension[];
export const armsOf = (d: Dimension): string[] => Object.keys(CHOICES[d]);
