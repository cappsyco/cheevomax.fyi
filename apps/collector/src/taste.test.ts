import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildGameDoc,
  buildIdf,
  cosineSimilarity,
  tasteScores,
  tokenize,
  weightDocs,
} from '../../../packages/shared/src/recs/taste';

test('tokenize splits camelCase, drops noise, and strips plurals', () => {
  assert.deepEqual(tokenize('KillBoss'), ['kill', 'boss']);
  assert.deepEqual(tokenize('Bosses defeated'), ['boss', 'defeated']);
  assert.deepEqual(tokenize('Chests and items'), ['chest', 'and', 'item']);
  assert.deepEqual(tokenize('a to of'), []);
  assert.deepEqual(tokenize('beatBossNow'), ['beat', 'boss', 'now']);
});

test('cosine of a doc with itself is 1', () => {
  const doc = buildGameDoc(1, ['Defeat the giant boss without taking damage']);
  const idf = buildIdf([doc]);
  const [weighted] = weightDocs([doc], idf);
  assert.ok(Math.abs(cosineSimilarity(weighted!, weighted!) - 1) < 1e-9);
});

test('shared vocabulary yields higher similarity than disjoint', () => {
  const profile = buildGameDoc(1, ['Defeat the boss without dying', 'Complete every mission']);
  const similar = buildGameDoc(2, ['Defeat the final boss without taking damage']);
  const unrelated = buildGameDoc(3, ['Play a round of the card minigame']);
  const idf = buildIdf([profile, similar, unrelated]);
  const [p, s, u] = weightDocs([profile, similar, unrelated], idf);
  assert.ok(cosineSimilarity(p!, s!) > cosineSimilarity(p!, u!));
});

test('tasteScores takes the best match against the profile', () => {
  const a = buildGameDoc(1, ['Collect all hidden artifacts in the world']);
  const b = buildGameDoc(2, ['Win the championship race on every track']);
  const cand1 = buildGameDoc(10, ['Collect all hidden relics in the world']);
  const cand2 = buildGameDoc(11, ['Sing a song at the karaoke bar']);
  const idf = buildIdf([a, b, cand1, cand2]);
  const [pa, pb, pc1, pc2] = weightDocs([a, b, cand1, cand2], idf);
  const { profileCount, scores } = tasteScores([pa!, pb!], [pc1!, pc2!]);
  assert.equal(profileCount, 2);
  assert.ok((scores.get(10) ?? 0) > (scores.get(11) ?? 0));
});

test('games with no shared vocabulary score zero', () => {
  const profile = buildGameDoc(1, ['Defeat the boss']);
  const cand = buildGameDoc(2, ['Bake a cake']);
  const idf = buildIdf([profile, cand]);
  const [p, c] = weightDocs([profile, cand], idf);
  assert.equal(tasteScores([p!], [c!]).scores.get(2), 0);
});
