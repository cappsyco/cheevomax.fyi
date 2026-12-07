import type { Tier } from './api';

export const TIERS: readonly Tier[] = ['Bronze', 'Silver', 'Gold', 'Diamond'];

export const TIER_CLASS: Record<Tier, string> = {
  Bronze: 'bg-amber-800/40 text-amber-300 border-amber-700/60',
  Silver: 'bg-zinc-500/20 text-zinc-200 border-zinc-400/50',
  Gold: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
  Diamond: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
};

export const TIER_BAR: Record<Tier, string> = {
  Bronze: 'bg-amber-600',
  Silver: 'bg-zinc-400',
  Gold: 'bg-yellow-400',
  Diamond: 'bg-cyan-400',
};

export function TierBadge({ tier }: { tier: string | null }) {
  if (!tier) {
    return (
      <span className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-500">
        unscored
      </span>
    );
  }
  const cls = TIER_CLASS[tier as Tier] ?? 'border-zinc-700 text-zinc-500';
  return <span className={`rounded border px-2 py-0.5 text-xs font-medium ${cls}`}>{tier}</span>;
}
