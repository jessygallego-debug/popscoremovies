export default function MonthYearPicker({ label, month, year, years, allowAll, onChange }: {
  label: string;
  month: number;
  year: number;
  years: number[];
  allowAll?: boolean;
  onChange: (year: number, month: number) => void;
}) {
  const today = new Date();
  return (
    <div className="flex max-w-full items-center divide-x divide-white/15 rounded-xl border border-white/15 bg-slate-950 text-sm font-bold text-yellow-300">
      <select aria-label={label + " month"} value={month}
        onChange={e => onChange(year, Number(e.target.value))}
        className="min-h-11 min-w-0 rounded-l-xl bg-slate-950 px-2 focus-visible:outline-yellow-300">
        {allowAll && <option value={0}>All months</option>}
        {Array.from({length:12}, (_, i) => (
          <option key={i} value={i+1} disabled={year === today.getFullYear() && i > today.getMonth()}>
            {new Date(2000,i,1).toLocaleString("en-US",{month:"long"})}
          </option>
        ))}
      </select>
      <select aria-label={label + " year"} value={year}
        onChange={e => onChange(Number(e.target.value), month)}
        className="min-h-11 min-w-0 rounded-r-xl bg-slate-950 px-2 focus-visible:outline-yellow-300">
        {years.map(value => <option key={value}>{value}</option>)}
      </select>
    </div>
  );
}
