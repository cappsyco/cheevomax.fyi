// Taste recommendations — powers the "For you" filter on Next 100%.
//
// Scores each candidate game by tf-idf cosine similarity between its
// achievement text (displayName + description) and the user's completed
// (100%ed) games. The score is the max similarity against any profile game
// ("resembles some game you actually finished"). Generic achievement words
// ("complete", "collect") are downweighted automatically by idf, so no
// stoplist is needed.

export interface GameDoc {
  appid: number;
  /** token -> raw term frequency */
  tf: Map<string, number>;
}

export interface WeightedDoc {
  appid: number;
  /** token -> idf-weighted, L2-normalized weight */
  weights: Map<string, number>;
}

/**
 * Minimum max-cosine for a game to count as a taste match. Tuned against a
 * 580-game local library with 49 usable profile games (2026-10-20): 72 of 530
 * candidates clear it; near-duplicate editions score 0.9+, sequels and
 * same-franchise games land 0.14-0.35, unrelated genres sink below 0.05.
 */
export const TASTE_FLOOR = 0.12;

const MIN_TOKEN = 3;
const MAX_TOKEN = 24;

/**
 * Split free text into normalized tokens: camelCase is split before
 * lowercasing, everything non-letter is dropped, length is bounded, and
 * plural forms are stripped conservatively ("kills" -> "kill",
 * "bosses" -> "boss").
 */
export function tokenize(text: string): string[] {
  if (!text) return [];
  const split = text.replace(/([a-z\d])([A-Z])/g, '$1 $2');
  const out: string[] = [];
  for (const raw of split.toLowerCase().split(/[^a-z]+/)) {
    let t = raw;
    if (t.length < MIN_TOKEN || t.length > MAX_TOKEN) continue;
    if (t.length > 4 && t.endsWith('ies') && t.length <= 10) {
      t = `${t.slice(0, -3)}y`;
    } else if (t.length > 5 && /(sses|xes|zes|ches|shes)$/.test(t)) {
      t = t.slice(0, -2);
    } else if (t.length > 4 && t.endsWith('s') && !/(ss|us|is)$/.test(t.slice(0, -1))) {
      t = t.slice(0, -1);
    }
    out.push(t);
  }
  return out;
}

/** Build a per-game bag-of-tokens doc from that game's achievement texts. */
export function buildGameDoc(appid: number, texts: string[]): GameDoc {
  const tf = new Map<string, number>();
  for (const text of texts) {
    for (const token of tokenize(text)) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }
  }
  return { appid, tf };
}

/** Smoothed inverse document frequency, documents = games. */
export function buildIdf(docs: GameDoc[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const token of doc.tf.keys()) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  const n = docs.length;
  const idf = new Map<string, number>();
  for (const [token, d] of df) {
    idf.set(token, Math.log((1 + n) / (1 + d)) + 1);
  }
  return idf;
}

/**
 * Apply (1 + log(tf)) * idf and L2-normalize, so cosine reduces to a dot
 * product.
 */
export function weightDocs(docs: GameDoc[], idf: Map<string, number>): WeightedDoc[] {
  return docs.map((doc) => {
    const weights = new Map<string, number>();
    let norm = 0;
    for (const [token, count] of doc.tf) {
      const w = (1 + Math.log(count)) * (idf.get(token) ?? 0);
      if (w === 0) continue;
      weights.set(token, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (const [token, w] of weights) {
        weights.set(token, w / norm);
      }
    }
    return { appid: doc.appid, weights };
  });
}

/** Dot product of two L2-normalized docs (both must be normalized). */
export function cosineSimilarity(a: WeightedDoc, b: WeightedDoc): number {
  const [small, large] = a.weights.size <= b.weights.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [token, w] of small.weights) {
    const other = large.weights.get(token);
    if (other !== undefined) dot += w * other;
  }
  return dot;
}

export interface TasteScores {
  /** Completed games that contributed text to the profile. */
  profileCount: number;
  /** candidate appid -> max cosine similarity against any profile doc. */
  scores: Map<number, number>;
}

/** Max-cosine of each candidate against the completed-games profile. */
export function tasteScores(profile: WeightedDoc[], candidates: WeightedDoc[]): TasteScores {
  const usableProfile = profile.filter((p) => p.weights.size > 0);
  const scores = new Map<number, number>();
  for (const cand of candidates) {
    if (cand.weights.size === 0) continue;
    let best = 0;
    for (const p of usableProfile) {
      const s = cosineSimilarity(cand, p);
      if (s > best) best = s;
    }
    scores.set(cand.appid, best);
  }
  return { profileCount: usableProfile.length, scores };
}
