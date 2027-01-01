import { Fragment } from 'react';
import { PATH_MAX_DEPTH, type PathTrace } from '../hooks/usePathTrace.ts';
import { buildPathSteps } from '../lib/graphPath.ts';
import { entityTitle } from '../lib/entityTitle.ts';
import { getNodeColor } from '../lib/nodeStyles.ts';

type Props = {
  trace: PathTrace;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
};

export default function PathBreadcrumb({ trace, selectedId, onSelect, onClear }: Props) {
  if (trace.status === 'idle') return null;

  return (
    <section aria-label="Shortest path" className="rounded-lg border border-cyan-400/30 bg-cyan-400/5 px-3 py-2">
      <div className="flex items-center justify-between mb-1.5">
        <h2 className="text-xs text-cyan-200">
          Shortest path
          {trace.status === 'found' && ` · ${trace.path.distance} ${trace.path.distance === 1 ? 'hop' : 'hops'}`}
        </h2>
        <button onClick={onClear} className="text-xs text-gray-400 hover:text-white">Clear</button>
      </div>

      {trace.status === 'loading' && <p className="text-xs text-gray-400">Tracing…</p>}
      {trace.status === 'none' && (
        <p className="text-xs text-gray-300">These two are not connected within {PATH_MAX_DEPTH} hops.</p>
      )}
      {trace.status === 'error' && <p className="text-xs text-red-300">{trace.message}</p>}
      {trace.status === 'found' && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
          {buildPathSteps(trace.path).map(step => (
            <Fragment key={step.id}>
              {step.hop && (
                <span className="text-xs text-gray-500">
                  {step.hop.forward ? '—' : '←'}[{step.hop.relations.join(', ')}]{step.hop.forward ? '→' : '—'}
                </span>
              )}
              <button
                onClick={() => onSelect(step.id)}
                aria-current={step.id === selectedId ? 'step' : undefined}
                className={`flex items-center gap-1.5 max-w-full px-1.5 py-0.5 rounded hover:bg-gray-800 ${
                  step.id === selectedId ? 'bg-gray-800 text-white' : 'text-gray-200'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: getNodeColor(step.entity?.type ?? '') }}
                />
                <span className="truncate">{step.entity ? entityTitle(step.entity, 40) : step.id.slice(0, 8)}</span>
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </section>
  );
}
