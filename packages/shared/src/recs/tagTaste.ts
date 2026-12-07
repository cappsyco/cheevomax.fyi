// Tag-based taste matching — powers the Discover page.
//
// Same tf-idf cosine machinery as recs/taste.ts, but the "vocabulary" is Steam
// store tags (genres, themes, mechanics) rather than achievement text. Tags are
// available for any appid without crawling achievements, so this is the primary
// Discover signal; achievement-text similarity is blended in where present.

import { buildGameDoc, buildIdf, tasteScores, type WeightedDoc, weightDocs } from './taste';

export interface TagMatch {
  appid: number;
  score: number;
  /**
   * The single profile game (a game the user 100%ed) whose tag vector is most
   * similar — drives the "because you 100%ed X" explanation.
   */
  becauseAppid: number;
}

/** 0..1 of the candidate's tags shared with the profile's tag vocabulary. */
export function tagOverlap(profile: Set<string>, tags: string[]): number {
  if (tags.length === 0) return 0;
  let hits = 0;
  for (const tag of new Set(tags)) {
    if (profile.has(tag.toLowerCase())) hits += 1;
  }
  return hits / new Set(tags).size;
}

export interface TagTasteInput {
  /** profile appid -> tags of a game the user completed */
  profile: Map<number, string[]>;
  /** candidate appid -> tags */
  candidates: Map<number, string[]>;
}

/**
 * Score every candidate against the completed-games tag profile. Uses the same
 * smooth-idf weighting as achievement matching so ubiquitous tags ("Indie",
 * "Singleplayer") contribute little and distinctive ones ("Metroidvania")
 * dominate. Unusual tags only present in the profile get a small floor idf so
 * they still count.
 */
export function scoreTagTaste(input: TagTasteInput): TagMatch[] {
  const profileEntries = [...input.profile.entries()].filter(([, tags]) => tags.length > 0);
  const candidateEntries = [...input.candidates.entries()].filter(([, tags]) => tags.length > 0);
  if (profileEntries.length === 0 || candidateEntries.length === 0) return [];

  const allDocs = [
    ...profileEntries.map(([appid, tags]) => buildGameDoc(appid, tags)),
    ...candidateEntries.map(([appid, tags]) => buildGameDoc(appid, tags)),
  ];
  const idf = buildIdf(allDocs);
  const profileWeighted = weightDocs(
    profileEntries.map(([appid, tags]) => buildGameDoc(appid, tags)),
    idf,
  );
  const candidateWeighted = weightDocs(
    candidateEntries.map(([appid, tags]) => buildGameDoc(appid, tags)),
    idf,
  );

  const profileVocab = new Set<string>();
  for (const [, tags] of profileEntries) {
    for (const tag of tags) profileVocab.add(tag.toLowerCase());
  }

  const byId = new Map<number, WeightedDoc>(candidateWeighted.map((doc) => [doc.appid, doc]));
  const { scores } = tasteScores(profileWeighted, candidateWeighted);

  const out: TagMatch[] = [];
  for (const [appid] of candidateEntries) {
    const cand = byId.get(appid);
    if (!cand) continue;
    const raw = scores.get(appid) ?? 0;
    const overlap = tagOverlap(profileVocab, input.candidates.get(appid) ?? []);
    // Blend cosine with plain overlap: cosine rewards distinctive shared tags,
    // overlap keeps breadth from being ignored on very short tag lists.
    const score = 0.7 * raw + 0.3 * overlap * overlap;
    if (score <= 0) continue;
    out.push({
      appid,
      score,
      becauseAppid: bestProfileMatch(cand, profileEntries, profileWeighted),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

function bestProfileMatch(
  cand: WeightedDoc,
  profileEntries: Array<[number, string[]]>,
  profileWeighted: WeightedDoc[],
): number {
  let bestAppid = profileEntries[0]?.[0] ?? 0;
  let best = -1;
  for (let i = 0; i < profileEntries.length; i += 1) {
    const p = profileWeighted[i];
    if (!p) continue;
    let dot = 0;
    for (const [token, w] of cand.weights) {
      const other = p.weights.get(token);
      if (other !== undefined) dot += w * other;
    }
    if (dot > best) {
      best = dot;
      bestAppid = profileEntries[i]?.[0] ?? bestAppid;
    }
  }
  return bestAppid;
}
