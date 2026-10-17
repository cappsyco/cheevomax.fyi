// S6 — description NLP difficulty prior (D6: regex/keyword rules, no LLM).
//
// Classifies displayName + description into a difficulty prior in [0,1] where
// higher = harder, plus the list of pattern flags that fired. Rules are
// explainable, zero-cost and unit-testable. The prior is a Layer-1 input: it is
// the only per-achievement signal that works for games the user does not own.

export interface NlpRule {
  flag: string;
  re: RegExp;
  /** Positive = pushes toward harder, negative = toward easier. */
  weight: number;
}

/** Pattern step applied to the running 0.5 baseline for each matching rule. */
export const NLP_STEP = 0.15;

export const HARD_RULES: NlpRule[] = [
  {
    flag: 'hard_mode',
    re: /\b(nightmare|hardcore|death march|apocalypse|infernal|merciless|brutal|insane|extreme|survival mode|iron ?man|ironman)\b/i,
    weight: 1,
  },
  {
    flag: 'speed_constraint',
    re: /\b(speed ?run(ner|ning)?|beat the clock)\b|\b(under|within|in less than|in under|no more than|less than)\s+\d+\s*(min(ute)?s?|hours?|hrs?|seconds?|secs?)\b/i,
    weight: 1,
  },
  {
    flag: 'no_death',
    re: /\b(no[- ]death|no[- ]hit|without dying|never die(s|d)?|without losing (a )?life|permadeath|flawless|without taking damage|without being detected|without being seen|undetected|untouched)\b/i,
    weight: 1,
  },
  {
    flag: 'exhaustive',
    re: /\b(collect|find|gather|acquire|get|earn|unlock)\s+all\b|\ball\s+\d+\b|\bevery\s+\d+\b|\b100\s?%|\b(all of the|every single)\b/i,
    weight: 1,
  },
  {
    flag: 'online_required',
    re: /\b(multiplayer|online|co-?op|pvp|ranked|matchmaking|play with (a )?friend|with friends|against other players)\b/i,
    weight: 0.7,
  },
];

export const EASY_RULES: NlpRule[] = [
  {
    flag: 'progression',
    re: /\b(complete|finish|clear|beat)\s+(the\s+)?(chapter|act|mission|level|stage|tutorial|prologue|epilogue)\b|\b(chapter|act|mission|level|stage)\s+\d+\b|\b(tutorial|prologue|epilogue|first mission|first level|first chapter)\b/i,
    weight: 1,
  },
  {
    flag: 'participation',
    re: /\b(play|launch|start|begin|boot)\s+(up\s+)?the\s+(game|match|app|campaign)\b|\bplay a (match|game|round)\b|\b(first steps|first game|first match|first time)\b/i,
    weight: 0.7,
  },
  {
    flag: 'short_playtime',
    re: /\bplay for\s+\d+\s*(min(ute)?s?|hours?|hrs?)\b/i,
    weight: 0.7,
  },
];

export interface NlpResult {
  /** Difficulty prior in [0,1]; higher = harder. */
  prior: number;
  /** Distinct pattern flags that fired, in evaluation order. */
  flags: string[];
  /** False when only the name was available (Steam omits hidden descriptions). */
  hasDescription: boolean;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Classify a single achievement. Pass `description` as null/undefined for
 * hidden achievements (Steam omits their description); the result is then
 * name-only and `hasDescription` is false so callers can lower confidence.
 */
export function classifyAchievement(
  displayName: string | null | undefined,
  description: string | null | undefined,
): NlpResult {
  const name = displayName ?? '';
  const desc = description ?? '';
  const text = `${name}\n${desc}`.trim();
  const hasDescription = desc.trim().length > 0;

  let score = 0.5;
  const flags: string[] = [];

  for (const rule of HARD_RULES) {
    if (rule.re.test(text)) {
      score += rule.weight * NLP_STEP;
      flags.push(rule.flag);
    }
  }
  for (const rule of EASY_RULES) {
    if (rule.re.test(text)) {
      score += rule.weight * -NLP_STEP;
      flags.push(rule.flag);
    }
  }

  return { prior: clamp01(score), flags, hasDescription };
}
