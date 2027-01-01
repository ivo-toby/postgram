import { useState } from 'react';
import type { ActivityFeed, ActivityStatus } from '../hooks/useActivityStream.ts';
import { edgeTargetId, entityIdOf } from '../lib/activity.ts';
import type { ActivityEntry } from '../lib/types.ts';
import { getNodeColor } from '../lib/nodeStyles.ts';

type Props = {
  feed: ActivityFeed;
  /** Title of an entity, when the page knows it. */
  getLabel: (id: string) => string | null;
  onOpenEntity: (id: string) => void;
};

const OPEN_KEY = 'pgm_activity_open';

const STATUS: Record<ActivityStatus, { label: string; dot: string }> = {
  idle: { label: 'Off', dot: 'bg-gray-500' },
  connecting: { label: 'Connecting', dot: 'bg-amber-400' },
  live: { label: 'Live', dot: 'bg-emerald-400' },
  reconnecting: { label: 'Reconnecting', dot: 'bg-amber-400' },
  unavailable: { label: 'Not available on this server', dot: 'bg-red-400' },
};

function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString()} ${time}`;
}

function Receipt({ entry, getLabel, onOpenEntity }: { entry: ActivityEntry } & Omit<Props, 'feed'>) {
  const entityId = entityIdOf(entry);
  const target = edgeTargetId(entry);
  const relation = entry.details['relation'];
  const link = (id: string, type: string | null) => (
    <button
      onClick={() => onOpenEntity(id)}
      title={id}
      className="flex min-w-0 max-w-full items-center gap-1.5 rounded text-left text-gray-200 hover:text-white hover:underline"
    >
      {type && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: getNodeColor(type) }} />}
      <span className="truncate">{getLabel(id) ?? `${type ?? 'entity'} ${id.slice(0, 8)}`}</span>
    </button>
  );

  return (
    <li className="flex flex-col gap-1 px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="font-medium text-gray-100">{entry.operation}</span>
        <span className="min-w-0 truncate rounded-full bg-gray-800 px-2 py-0.5 text-[11px] text-gray-300">
          {entry.client_name ?? 'system'}
        </span>
        <time dateTime={entry.timestamp} className="ml-auto shrink-0 tabular-nums text-gray-500">
          {formatTime(entry.timestamp)}
        </time>
      </div>
      {entityId
        ? link(entityId, entry.entity_type)
        : entry.entity_id && <span className="text-gray-500">workspace {entry.entity_id.slice(0, 8)}</span>}
      {target && (
        <div className="flex min-w-0 items-center gap-1.5 text-gray-500">
          <span className="shrink-0">{typeof relation === 'string' ? relation : 'linked'} →</span>
          {link(target, null)}
        </div>
      )}
    </li>
  );
}

/** One card per audit-log row, newest first. Sits over the graph canvas. */
export default function ActivityDrawer({ feed, getLabel, onOpenEntity }: Props) {
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== 'false');
  const status = STATUS[feed.status];

  function toggle() {
    localStorage.setItem(OPEN_KEY, String(!open));
    setOpen(!open);
  }

  return (
    <section
      aria-label="Activity"
      className="absolute right-4 top-4 z-10 flex max-h-[calc(100%-20rem)] min-h-10 w-80 max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-lg border border-gray-700 bg-gray-900"
      style={open ? undefined : { width: 'auto' }}
    >
      <button
        onClick={toggle}
        aria-expanded={open}
        className="flex h-10 shrink-0 items-center gap-2 px-3 text-xs text-gray-200 hover:bg-gray-800"
      >
        <span className={`h-2 w-2 rounded-full ${status.dot}`} />
        <span>Activity</span>
        <span role="status" className="text-gray-500">{status.label}</span>
        <span aria-hidden="true" className="ml-auto pl-2 text-gray-500">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        feed.entries.length === 0 ? (
          <p className="border-t border-gray-800 px-3 py-2 text-xs text-gray-500">
            Nothing recorded yet. Stores, updates and links from any client show up here.
          </p>
        ) : (
          <ul className="min-h-0 divide-y divide-gray-800 overflow-y-auto border-t border-gray-800">
            {feed.entries.map(entry => (
              <Receipt key={entry.id} entry={entry} getLabel={getLabel} onOpenEntity={onOpenEntity} />
            ))}
          </ul>
        )
      )}
    </section>
  );
}
