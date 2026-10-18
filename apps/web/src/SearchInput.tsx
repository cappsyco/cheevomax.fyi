export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative ml-auto w-full sm:w-64">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 pr-8 text-sm placeholder:text-slate-500"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute inset-y-0 right-1.5 my-auto flex h-5 w-5 items-center justify-center rounded-full text-slate-500 hover:bg-slate-700 hover:text-slate-200"
        >
          ✕
        </button>
      )}
    </div>
  );
}
