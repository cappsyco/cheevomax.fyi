const DAY_MS = 24 * 60 * 60 * 1000;

export interface IntervalInput {
  /** Max absolute percentage-point change since the previous snapshot, or null if this is the first. */
  lastPctChange: number | null;
  /** Number of application users who own the game (0 for bootstrap-only games). */
  userCount: number;
}

/**
 * Decide when to revisit a game.
 *
 * Base interval is driven by observed volatility (S2 signals add value the
 * more often a volatile game is sampled). Popularity caps the interval so
 * games our users actually own stay fresh.
 *
 *   |change| >= 1.0pp   -> 2 days
 *   |change| >= 0.1pp   -> 7 days
 *   otherwise           -> 30 days
 *   first snapshot      -> 7 days
 *
 * Caps: >=100 owners -> at most 3 days; >=1000 owners -> at most 1 day.
 */
export function nextCrawlIntervalMs({ lastPctChange, userCount }: IntervalInput): number {
  let interval: number;
  if (lastPctChange === null) {
    interval = 7 * DAY_MS;
  } else {
    const change = Math.abs(lastPctChange);
    if (change >= 1.0) interval = 2 * DAY_MS;
    else if (change >= 0.1) interval = 7 * DAY_MS;
    else interval = 30 * DAY_MS;
  }

  if (userCount >= 1000) interval = Math.min(interval, DAY_MS);
  else if (userCount >= 100) interval = Math.min(interval, 3 * DAY_MS);

  return interval;
}

/**
 * Exponential-ish backoff for a game that keeps failing to fetch.
 * Capped at 7 days so a permanently broken appid still gets retried.
 */
export function failureBackoffMs(consecutiveFailures: number): number {
  const steps = Math.min(Math.max(consecutiveFailures, 1), 6);
  return Math.min(steps * 6 * 60 * 60 * 1000, 7 * DAY_MS);
}

/**
 * Ordering weight for the crawl queue: games more of our users own, and games
 * whose percentages are moving, are visited first when the tick budget is tight.
 *
 * priority_score = userCount + 100 * |change|
 */
export function priorityScore(userCount: number, lastPctChange: number | null): number {
  return userCount + 100 * Math.abs(lastPctChange ?? 0);
}
