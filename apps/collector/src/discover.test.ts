import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoreLike, parseStoreTags } from '../../../packages/shared/src/steam/store-tags';
import { scoreTagTaste, tagOverlap } from '../../../packages/shared/src/recs/tagTaste';

test('parseStoreTags extracts app_tag anchors and drops boilerplate', () => {
  const html = `
    <div class="glance_tags popular_tags">
      <a class="app_tag" href="?tag=1">Action Roguelike</a>
      <a class="app_tag" href="?tag=2">Roguelite</a>
      <a class="app_tag" href="?tag=3">Indie</a>
      <a class="app_tag" href="#">+</a>
      <a class="app_tag" href="#">(?)</a>
    </div>`;
  assert.deepEqual(parseStoreTags(html), ['Action Roguelike', 'Roguelite', 'Indie']);
});

test('parseStoreTags dedupes case-insensitively and returns [] with no tags', () => {
  const html = `<a class="app_tag">Indie</a><a class="app_tag">indie</a>`;
  assert.deepEqual(parseStoreTags(html), ['Indie']);
  assert.deepEqual(parseStoreTags('<html><body>no tags</body></html>'), []);
});

test('parseMoreLike reads data-ds-appid in order, deduped', () => {
  const html = `<div data-ds-appid="100"></div><div data-ds-appid="200"></div><div data-ds-appid="100"></div>`;
  assert.deepEqual(parseMoreLike(html), [100, 200]);
});

test('tagOverlap is the fraction of candidate tags in the profile vocab', () => {
  const profile = new Set(['action', 'roguelike', 'indie']);
  assert.equal(tagOverlap(profile, ['Action', 'Roguelike']), 1);
  assert.equal(tagOverlap(profile, ['Action', 'Puzzle', 'Platformer', 'Indie']), 0.5);
  assert.equal(tagOverlap(profile, []), 0);
});

test('scoreTagTaste ranks tag-similar games above unrelated ones', () => {
  const matches = scoreTagTaste({
    profile: new Map([
      [1, ['Action Roguelike', 'Roguelite', 'Difficult']],
      [2, ['Metroidvania', 'Exploration', 'Singleplayer']],
    ]),
    candidates: new Map([
      [10, ['Action Roguelike', 'Roguelite', 'Difficult']],
      [11, ['Roguelite', 'Hack and Slash']],
      [12, ['Casual', 'Point & Click', 'Puzzle']],
    ]),
  });
  assert.equal(matches.length, 2);
  assert.equal(matches[0]!.appid, 10);
  assert.equal(matches[0]!.becauseAppid, 1);
  assert.equal(matches[1]!.appid, 11);
  assert.ok(matches.every((m) => m.appid !== 12));
  assert.ok(matches[0]!.score > matches[1]!.score);
});

test('scoreTagTaste returns [] when the profile has no tags', () => {
  const matches = scoreTagTaste({
    profile: new Map([[1, []]]),
    candidates: new Map([[10, ['Action']]]),
  });
  assert.deepEqual(matches, []);
});
