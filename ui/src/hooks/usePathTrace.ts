import { useCallback, useMemo, useRef, useState } from 'react';
import type { ApiClient } from '../lib/api.ts';
import type { GraphPath } from '../lib/types.ts';

export const PATH_MAX_DEPTH = 6;

export type PathTrace =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'found'; path: GraphPath }
  | { status: 'none' }
  | { status: 'error'; message: string };

export function usePathTrace(api: ApiClient) {
  const [trace, setTrace] = useState<PathTrace>({ status: 'idle' });
  const requestRef = useRef(0);

  const clear = useCallback(() => {
    requestRef.current += 1;
    setTrace({ status: 'idle' });
  }, []);

  /** Resolves with the path when found and still the latest request. */
  const run = useCallback(async (from: string, to: string): Promise<GraphPath | null> => {
    const request = ++requestRef.current;
    setTrace({ status: 'loading' });
    try {
      const path = await api.getGraphPath(from, to, { max_depth: PATH_MAX_DEPTH });
      if (request !== requestRef.current) return null;
      setTrace(path.found ? { status: 'found', path } : { status: 'none' });
      return path.found ? path : null;
    } catch (error) {
      if (request === requestRef.current) {
        setTrace({ status: 'error', message: error instanceof Error ? error.message : 'Path lookup failed' });
      }
      return null;
    }
  }, [api]);

  return useMemo(() => ({ trace, run, clear }), [trace, run, clear]);
}
