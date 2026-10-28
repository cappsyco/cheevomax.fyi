import type { ReactNode } from 'react';
import { ArrowLeftIcon } from './icons';

const TIERS: Array<{ label: string; range: string; cls: string; blurb: string }> = [
  {
    label: 'Bronze',
    range: '0–39',
    cls: 'border-amber-700/60 bg-amber-800/40 text-amber-300',
    blurb: 'Common achievements the vast majority of players unlock.',
  },
  {
    label: 'Silver',
    range: '40–69',
    cls: 'border-slate-400/50 bg-slate-500/20 text-slate-200',
    blurb: 'A moderate step up — some effort or a second playthrough.',
  },
  {
    label: 'Gold',
    range: '70–89',
    cls: 'border-yellow-500/50 bg-yellow-500/20 text-yellow-300',
    blurb: 'Demanding: mastery, long grinds, or precise challenges.',
  },
  {
    label: 'Diamond',
    range: '90–100',
    cls: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200',
    blurb: 'The rarest of the rare across the whole catalogue.',
  },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-slate-800 pt-6">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-slate-400">{children}</div>
    </section>
  );
}

export function MethodologyPage({
  onBack,
  backLabel,
}: {
  onBack: () => void;
  backLabel: string;
}) {
  return (
    <div className="mx-auto max-w-3xl">
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-sm leading-none hover:bg-slate-800"
      >
        <ArrowLeftIcon className="h-4 w-4 shrink-0" />
        <span className="leading-none">{backLabel}</span>
      </button>

      <h1 className="mb-1 text-2xl font-semibold">Methodology</h1>
      <p className="mb-6 text-sm text-slate-400">
        How Cheevomax turns Steam&apos;s per-game unlock percentages into one
        difficulty score that means the same thing in every game.
      </p>

      <div className="space-y-6">
        <Section title="One score, every game">
          <p>
            Steam shows what percentage of players unlocked an achievement, but
            only within that game — 10% in one title is not comparable to 10% in
            another. Cheevomax scores every achievement against the full set of
            achievements our collector has seen, so a Gold means the same thing
            everywhere.
          </p>
          <p>
            The score is essentially the achievement&apos;s rarity rank in that
            corpus: roughly 0 is the most common achievement ever crawled and
            roughly 100 is the rarest.
          </p>
        </Section>

        <Section title="Tiers">
          <p>Each score falls into one of four absolute bands:</p>
          <ul className="mt-2 space-y-2">
            {TIERS.map((tier) => (
              <li key={tier.label} className="flex items-start gap-3">
                <span
                  className={`mt-0.5 shrink-0 rounded border px-2 py-0.5 text-xs font-medium ${tier.cls}`}
                >
                  {tier.label}
                </span>
                <span>
                  <span className="text-slate-300">{tier.range}</span> — {tier.blurb}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="What goes into it">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="text-slate-300">Global unlock percentage</span> —
              Steam&apos;s rarity signal, ranked across the corpus.
            </li>
            <li>
              <span className="text-slate-300">Achievement wording</span> — a
              light-touch text classifier nudges borderline achievements based on
              cues like “no damage”, “speedrun”, or “complete on the hardest
              difficulty”. The nudge is deliberately small (±5 points) so it can
              tip edges without distorting the distribution.
            </li>
            <li>
              <span className="text-slate-300">Confidence</span> — rarer data
              (very new games, tiny player bases, achievements at Valve&apos;s
              0.0% floor) is treated as lower confidence rather than a confident
              guess.
            </li>
          </ul>
        </Section>

        <Section title="Why scores can change">
          <p>
            More crawled games means a better corpus. As coverage grows, scores
            are recomputed and an achievement may move between tiers. Every
            score is versioned so reclassification is explainable rather than
            silent.
          </p>
        </Section>

        <Section title="Limitations">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Steam rounds unlock percentages to one decimal and floors them at
              0.0%, so ultra-rare achievements are indistinguishable from one
              another.
            </li>
            <li>
              Steam does not expose when an achievement was added, so a recent
              addition can look harder than it really is.
            </li>
            <li>
              Scores describe the average player, not you specifically — your
              own skill and playtime still matter most.
            </li>
          </ul>
        </Section>

        <Section title="Data attribution">
          <p>
            Achievement, game and playtime data come from the{' '}
            <a
              href="https://steamcommunity.com/dev"
              target="_blank"
              rel="noreferrer"
              className="text-sky-400 hover:underline"
            >
              Steam Web API
            </a>{' '}
            and are used under Valve&apos;s API terms. Owner estimates used for
            confidence come from SteamSpy (Sergey Galyonkin). Cheevomax is not
            affiliated with or endorsed by Valve.
          </p>
        </Section>
      </div>
    </div>
  );
}
