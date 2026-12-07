import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommunityAchievements } from '../../../packages/shared/src/steam/community';

function wrap(queryData: object): string {
  const root = {
    route: '/achievements/:appid',
    renderContext: { queryData: JSON.stringify(queryData) },
  };
  return `<!doctype html><html><body><script type="application/json" id="valve-ssr-data">${JSON.stringify(
    root,
  )}</script></body></html>`;
}

test('community: extracts achievements including hidden descriptions', () => {
  const html = wrap({
    mutations: [],
    queries: [
      {
        state: {
          data: {
            appid: 220,
            groups: [
              {
                achievements: [
                  {
                    internal_key: 0,
                    api_name: 'HL2_HIT_CANCOP_WITHCAN',
                    name: 'Defiant',
                    description: 'Hit the trashcan cop with the can.',
                    hidden: true,
                    archived: false,
                    icon_achieved: 'https://example.com/a.jpg',
                    icon_unachieved: 'https://example.com/a_bw.jpg',
                  },
                  {
                    internal_key: 1,
                    api_name: 'HL2_BEAT_GAME',
                    name: 'Beat HL2',
                    description: 'Beat the game.',
                    hidden: false,
                    archived: false,
                    icon_achieved: 'https://example.com/b.jpg',
                    icon_unachieved: 'https://example.com/b_bw.jpg',
                  },
                ],
              },
            ],
          },
        },
      },
    ],
  });

  const result = parseCommunityAchievements(html);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    apiName: 'HL2_HIT_CANCOP_WITHCAN',
    name: 'Defiant',
    description: 'Hit the trashcan cop with the can.',
    hidden: true,
    archived: false,
    icon: 'https://example.com/a.jpg',
    iconGray: 'https://example.com/a_bw.jpg',
  });
  assert.equal(result[1]?.hidden, false);
});

test('community: empty description becomes null and archived is preserved', () => {
  const html = wrap({
    queries: [
      {
        state: {
          data: {
            appid: 1,
            groups: [
              {
                achievements: [
                  {
                    api_name: 'A',
                    name: 'A',
                    description: '',
                    hidden: 1,
                    archived: true,
                  },
                ],
              },
            ],
          },
        },
      },
    ],
  });

  const result = parseCommunityAchievements(html);
  assert.equal(result.length, 1);
  assert.equal(result[0]?.description, null);
  assert.equal(result[0]?.hidden, true);
  assert.equal(result[0]?.archived, true);
  assert.equal(result[0]?.icon, null);
});

test('community: returns [] when the SSR script is absent', () => {
  assert.deepEqual(parseCommunityAchievements('<html><body>nope</body></html>'), []);
});

test('community: handles a top-level queryData object (not a string)', () => {
  const root = {
    renderContext: {
      queryData: {
        queries: [
          {
            state: {
              data: {
                appid: 9,
                groups: [
                  { achievements: [{ api_name: 'X', name: 'X', description: 'd', hidden: false }] },
                ],
              },
            },
          },
        ],
      },
    },
  };
  const html = `<script type="application/json" id="valve-ssr-data">${JSON.stringify(root)}</script>`;
  const result = parseCommunityAchievements(html);
  assert.equal(result.length, 1);
  assert.equal(result[0]?.description, 'd');
});
