interface Props {
  label: string;
  value: number;
  warn: number;
  bad: number;
}

export default function PrpGauge({ label, value, warn, bad }: Props) {
  const color = value >= bad ? "#b91c1c" : value >= warn ? "#b45309" : "#15803d";
  return (
    <div className="my-2.5">
      <div className="flex justify-between text-sm mb-1">
        <span>{label}</span>
        <b style={{ color }}>{value.toFixed(1)}%</b>
      </div>
      <div className="h-2.5 rounded-md bg-slate-100 border border-slate-200 overflow-hidden">
        <div
          className="h-full rounded-md"
          style={{ width: `${Math.min(100, value)}%`, background: color }}
        />
      </div>
    </div>
  );
}
