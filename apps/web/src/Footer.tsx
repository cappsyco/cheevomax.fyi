export function Footer({ onOpenMethodology }: { onOpenMethodology: () => void }) {
  return (
    <footer className="mt-10 border-t border-slate-800 px-6 py-6 text-xs text-slate-500">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Data from the{' '}
          <a
            href="https://steamcommunity.com/dev"
            target="_blank"
            rel="noreferrer"
            className="text-slate-400 hover:text-slate-200"
          >
            Steam Web API
          </a>
          . Owner estimates from SteamSpy. Not affiliated with Valve.
        </p>
        <div className="flex shrink-0 items-center gap-4">
          <button
            type="button"
            onClick={onOpenMethodology}
            className="text-slate-400 hover:text-slate-200"
          >
            Methodology
          </button>
          <a
            href="https://store.steampowered.com/"
            target="_blank"
            rel="noreferrer"
            className="text-slate-400 hover:text-slate-200"
          >
            Steam
          </a>
        </div>
      </div>
    </footer>
  );
}
