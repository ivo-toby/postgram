import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, type ApiClient } from '../lib/api.ts';
import type { ActivityEntry } from '../lib/types.ts';

export type ActivityStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'unavailable';
export type ActivityListener = (entry: ActivityEntry) => void;

const BACKLOG_SIZE = 20;
const MAX_ENTRIES = 100;
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 30_000;
/** A connection that lasted this long was healthy, so the backoff restarts. */
const HEALTHY_MS = 10_000;

function mergeEntries(current: ActivityEntry[], incoming: ActivityEntry[]): ActivityEntry[] {
  const byId = new Map(current.map(entry => [entry.id, entry]));
  for (const entry of incoming) byId.set(entry.id, entry);
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, MAX_ENTRIES);
}

/** A 4xx will not fix itself on retry (old server, missing scope, bad key). */
function isPermanent(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 &&
    error.status !== 408 && error.status !== 429;
}

/**
 * Live audit-log receipts. `entries` holds the newest first; `subscribe` fires
 * only for events that arrive live, never for the backlog.
 */
export function useActivityStream(api: ApiClient, enabled: boolean) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [status, setStatus] = useState<ActivityStatus>('idle');
  const listenersRef = useRef(new Set<ActivityListener>());

  const subscribe = useCallback((listener: ActivityListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  // Receipts belong to one key; a different key may not see the same ones.
  useEffect(() => () => setEntries([]), [api]);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    async function connect() {
      let openedAt: number | null = null;
      try {
        await api.streamActivity({
          signal,
          onOpen: () => {
            openedAt = Date.now();
            setStatus('live');
            // Fetched after the stream is open, so nothing falls in between.
            api.listActivity({ limit: BACKLOG_SIZE })
              .then(res => {
                if (!signal.aborted) setEntries(prev => mergeEntries(prev, res.entries));
              })
              .catch(console.error);
          },
          onEntry: entry => {
            if (signal.aborted) return;
            setEntries(prev => mergeEntries(prev, [entry]));
            listenersRef.current.forEach(listener => listener(entry));
          },
        });
      } catch (error) {
        if (signal.aborted) return;
        if (isPermanent(error)) {
          setStatus('unavailable');
          return;
        }
      }
      if (signal.aborted) return;
      if (openedAt !== null && Date.now() - openedAt >= HEALTHY_MS) failures = 0;
      setStatus('reconnecting');
      const delay = Math.min(RETRY_BASE_MS * 2 ** failures, RETRY_MAX_MS);
      failures += 1;
      timer = setTimeout(() => void connect(), delay);
    }

    setStatus('connecting');
    void connect();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, enabled]);

  return useMemo(() => ({ entries, status, subscribe }), [entries, status, subscribe]);
}

export type ActivityFeed = ReturnType<typeof useActivityStream>;
