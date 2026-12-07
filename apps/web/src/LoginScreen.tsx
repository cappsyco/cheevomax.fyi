import { login } from './api';
import { TIER_CLASS, TIERS } from './tiers';

const LOGIN_FEATURES = [
  'One shared 0–100 difficulty score across your entire Steam library',
  'Bronze → Diamond tiers for every achievement in every game',
  'Ranked picks for your next easy 100% completion',
];

function StarBullet() {
  return (
    <svg viewBox="0 0 64 64" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        d="M32 12 L36.72 25.57 L51.02 25.82 L39.61 34.47 L43.76 48.18 L32 40 L20.24 48.18 L24.39 34.47 L12.98 25.82 L27.28 25.57 Z"
        fill="#f472b6"
      />
    </svg>
  );
}

export function LoginScreen() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-8 overflow-hidden bg-zinc-950 px-6 py-12 text-zinc-100">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(236,72,153,0.18),transparent_65%)]" />

      <div className="relative flex flex-col items-center gap-4">
        <div className="relative">
          <div
            className="absolute -inset-2 rounded-[28px] bg-pink-500/15 blur-xl"
            aria-hidden="true"
          />
          <img src="/favicon.svg" alt="" className="relative h-24 w-24" />
        </div>
        <div className="text-center">
          <h1 className="text-4xl font-bold tracking-tight">Cheevomax</h1>
          <p className="mx-auto mt-2 max-w-md text-zinc-400">
            Cross-game Steam achievement difficulty, ranked by one shared metric.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {TIERS.map((tier) => (
            <span
              key={tier}
              className={`rounded border px-2 py-0.5 text-xs font-medium ${TIER_CLASS[tier]}`}
            >
              {tier}
            </span>
          ))}
        </div>
      </div>

      <div className="relative w-full max-w-md divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-900/60">
        {LOGIN_FEATURES.map((feature) => (
          <div key={feature} className="flex items-center gap-3 px-5 py-3.5 text-sm text-zinc-300">
            <StarBullet />
            <span>{feature}</span>
          </div>
        ))}
      </div>

      <div className="relative flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={login}
          className="inline-flex items-center gap-2.5 rounded-md bg-pink-600 px-6 py-3 font-semibold shadow-lg shadow-pink-950/60 hover:bg-pink-500"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
            <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
          </svg>
          Sign in with Steam
        </button>
        <p className="max-w-xs text-center text-xs text-zinc-500">
          Steam OpenID sign-in — your password never touches Cheevomax.
        </p>
      </div>

      <p className="relative max-w-md text-center text-xs text-zinc-600">
        Data from the{' '}
        <a
          href="https://steamcommunity.com/dev"
          target="_blank"
          rel="noreferrer"
          className="text-zinc-500 hover:text-zinc-300"
        >
          Steam Web API
        </a>
        . Owner estimates from SteamSpy. Not affiliated with Valve.
      </p>
    </div>
  );
}
