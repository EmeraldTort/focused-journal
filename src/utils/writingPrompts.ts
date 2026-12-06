export type PromptCategory =
  | 'Daily reflection'
  | 'Gratitude'
  | 'Personal growth'
  | 'Memories'
  | 'Emotional reflection'
  | 'Future aspirations'
  | 'Self-discovery'
  | 'Creative thinking';

export interface WritingPromptItem {
  id: string;
  category: PromptCategory;
  text: string;
}

export const PROMPT_CATEGORIES: PromptCategory[] = [
  'Daily reflection',
  'Gratitude',
  'Personal growth',
  'Memories',
  'Emotional reflection',
  'Future aspirations',
  'Self-discovery',
  'Creative thinking',
];

export const WRITING_PROMPTS: WritingPromptItem[] = [
  // Daily reflection
  {
    id: 'dr-1',
    category: 'Daily reflection',
    text: 'What small detail from today would be easy to forget by next week, yet deserves to stay?',
  },
  {
    id: 'dr-2',
    category: 'Daily reflection',
    text: 'Where did your attention linger longest today, and did it feel chosen or accidental?',
  },
  {
    id: 'dr-3',
    category: 'Daily reflection',
    text: 'Describe one conversation or passing exchange today that stayed with you after it ended.',
  },
  {
    id: 'dr-4',
    category: 'Daily reflection',
    text: 'What felt unfinished at the close of today, and can it wait patiently until tomorrow?',
  },
  {
    id: 'dr-5',
    category: 'Daily reflection',
    text: 'If today had a pace—rushed, unhurried, uneven—what shaped that rhythm?',
  },

  // Gratitude
  {
    id: 'gr-1',
    category: 'Gratitude',
    text: 'Who made something subtly easier or kinder for you recently without noticing?',
  },
  {
    id: 'gr-2',
    category: 'Gratitude',
    text: 'What ordinary tool, place, or quiet habit in your life are you genuinely glad to have?',
  },
  {
    id: 'gr-3',
    category: 'Gratitude',
    text: 'Recall a moment of quiet relief from the past few days. What lifted the weight?',
  },
  {
    id: 'gr-4',
    category: 'Gratitude',
    text: 'What sensory pleasure—light, weather, taste, sound—made you pause recently?',
  },
  {
    id: 'gr-5',
    category: 'Gratitude',
    text: 'What past decision of yours is your present self quietly benefiting from today?',
  },

  // Personal growth
  {
    id: 'pg-1',
    category: 'Personal growth',
    text: 'What recent difficulty taught you something about how you respond under uncertainty?',
  },
  {
    id: 'pg-2',
    category: 'Personal growth',
    text: 'Where have you grown slightly more patient than you were a year ago?',
  },
  {
    id: 'pg-3',
    category: 'Personal growth',
    text: 'What habit or assumption are you quietly outgrowing right now?',
  },
  {
    id: 'pg-4',
    category: 'Personal growth',
    text: 'What skill or discipline feels worth learning slowly, without needing quick results?',
  },
  {
    id: 'pg-5',
    category: 'Personal growth',
    text: 'When did you last change your mind about something important, and what shifted it?',
  },

  // Memories
  {
    id: 'mem-1',
    category: 'Memories',
    text: 'Write about a room or street from earlier in your life as clearly as you can still picture it.',
  },
  {
    id: 'mem-2',
    category: 'Memories',
    text: 'What scent, song, or season reliably pulls you back to a specific chapter?',
  },
  {
    id: 'mem-3',
    category: 'Memories',
    text: 'Remember an afternoon when nothing urgent happened, yet it remained vivid in your memory.',
  },
  {
    id: 'mem-4',
    category: 'Memories',
    text: 'Recall a piece of advice you once dismissed that later began to make sense.',
  },
  {
    id: 'mem-5',
    category: 'Memories',
    text: 'What object have you kept for years, and what story sits behind keeping it?',
  },

  // Emotional reflection
  {
    id: 'er-1',
    category: 'Emotional reflection',
    text: 'What feeling has been sitting quietly beneath the surface today without needing to be fixed?',
  },
  {
    id: 'er-2',
    category: 'Emotional reflection',
    text: 'When do you feel most at ease in your own company lately?',
  },
  {
    id: 'er-3',
    category: 'Emotional reflection',
    text: 'What has been asking for too much of your energy, and what quietly restores it?',
  },
  {
    id: 'er-4',
    category: 'Emotional reflection',
    text: 'If you spoke to yourself about this week with the steadiness you offer a close friend, what would you say?',
  },
  {
    id: 'er-5',
    category: 'Emotional reflection',
    text: 'What boundary—spoken or unspoken—would bring a little more calm to your days?',
  },

  // Future aspirations
  {
    id: 'fa-1',
    category: 'Future aspirations',
    text: 'What would an unhurried, deeply satisfying ordinary Tuesday look like a year from now?',
  },
  {
    id: 'fa-2',
    category: 'Future aspirations',
    text: 'Which long-postponed project or curiosity keeps tapping quietly on your shoulder?',
  },
  {
    id: 'fa-3',
    category: 'Future aspirations',
    text: 'What do you hope to care less about by this time next year?',
  },
  {
    id: 'fa-4',
    category: 'Future aspirations',
    text: 'What kind of work or care do you want your upcoming season to be remembered for?',
  },
  {
    id: 'fa-5',
    category: 'Future aspirations',
    text: 'If you left a brief note for yourself six months ahead, what reminder would feel most grounding?',
  },

  // Self-discovery
  {
    id: 'sd-1',
    category: 'Self-discovery',
    text: 'What topics make you lose track of time when you begin reading or talking about them?',
  },
  {
    id: 'sd-2',
    category: 'Self-discovery',
    text: 'What part of your daily life feels most unmistakably yours, untouched by outside expectations?',
  },
  {
    id: 'sd-3',
    category: 'Self-discovery',
    text: 'When you feel resistance toward a task, what is that resistance usually trying to protect?',
  },
  {
    id: 'sd-4',
    category: 'Self-discovery',
    text: 'What contradiction in yourself have you come to accept rather than solve?',
  },
  {
    id: 'sd-5',
    category: 'Self-discovery',
    text: 'Which values do you practice effortlessly, and which ones take deliberate effort?',
  },

  // Creative thinking
  {
    id: 'ct-1',
    category: 'Creative thinking',
    text: 'Observe something right in front of you for thirty seconds and describe it without naming what it is.',
  },
  {
    id: 'ct-2',
    category: 'Creative thinking',
    text: 'Combine two unrelated things you noticed this week into the seed of a small story or idea.',
  },
  {
    id: 'ct-3',
    category: 'Creative thinking',
    text: 'Write down a question you have never asked anyone, and explore three possible answers.',
  },
  {
    id: 'ct-4',
    category: 'Creative thinking',
    text: 'If you could spend an afternoon inventing or building something purely for delight, what would it be?',
  },
  {
    id: 'ct-5',
    category: 'Creative thinking',
    text: 'Describe today from the perspective of an unhurried observer sitting across the room.',
  },
];

export function pickNextPrompt(
  category: PromptCategory | 'All',
  excludeId?: string
): WritingPromptItem {
  const pool =
    category === 'All'
      ? WRITING_PROMPTS
      : WRITING_PROMPTS.filter((p) => p.category === category);

  const candidates =
    pool.length > 1 && excludeId ? pool.filter((p) => p.id !== excludeId) : pool;

  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx] ?? WRITING_PROMPTS[0];
}
