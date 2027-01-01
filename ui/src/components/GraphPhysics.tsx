import type { Physics } from '../hooks/useLayout.ts';

type Props = {
  value: Physics;
  onChange: (value: Physics) => void;
};

const SLIDERS: Array<{ key: keyof Physics; label: string; min: number; max: number; step: number }> = [
  { key: 'repel', label: 'Repel', min: 0.5, max: 20, step: 0.5 },
  { key: 'linkLength', label: 'Link length', min: 0.4, max: 4, step: 0.1 },
];

export default function GraphPhysics({ value, onChange }: Props) {
  return (
    <div className="flex flex-col gap-2">
      {SLIDERS.map(({ key, label, min, max, step }) => (
        <label key={key} className="flex items-center gap-3 text-xs text-gray-400">
          <span className="w-20 shrink-0">{label}</span>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={value[key]}
            onChange={e => onChange({ ...value, [key]: Number(e.target.value) })}
            className="flex-1 min-w-0 accent-blue-500"
          />
          <span className="w-8 text-right tabular-nums text-gray-500">{value[key].toFixed(1)}</span>
        </label>
      ))}
    </div>
  );
}
