import type { GraphHub } from '../lib/types.ts';
import { entityTitle } from '../lib/entityTitle.ts';
import { getNodeColor } from '../lib/nodeStyles.ts';

type Props = {
  /** Null while loading. */
  hubs: GraphHub[] | null;
  error: string | null;
  selectedId: string | null;
  onSelect: (hub: GraphHub) => void;
};

export default function TopHubs({ hubs, error, selectedId, onSelect }: Props) {
  if (error) return <p className="text-xs text-red-400 px-1">{error}</p>;
  if (!hubs) return <p className="text-xs text-gray-500 px-1">Loading hubs…</p>;
  if (hubs.length === 0) return <p className="text-xs text-gray-500 px-1">No connected entities yet.</p>;

  return (
    <ol className="flex flex-col gap-0.5">
      {hubs.map(hub => (
        <li key={hub.id}>
          <button
            onClick={() => onSelect(hub)}
            aria-current={hub.id === selectedId ? 'true' : undefined}
            title={`${hub.type}: ${hub.in_degree} incoming, ${hub.out_degree} outgoing`}
            className={`w-full flex items-center gap-2 text-left px-2 py-1 rounded transition-colors ${
              hub.id === selectedId ? 'bg-gray-800 text-white' : 'text-gray-300 hover:bg-gray-800'
            }`}
          >
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: getNodeColor(hub.type) }} />
            <span className="text-sm truncate flex-1">{entityTitle(hub, 60)}</span>
            <span className="text-xs text-gray-500 tabular-nums">{hub.degree}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
