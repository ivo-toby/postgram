import { useEffect } from 'react';
import type { ApiClient } from '../lib/api.ts';
import { edgeTargetId, removesEntity, touchedIds } from '../lib/activity.ts';
import { PULSE_MS } from '../lib/graphStyle.ts';
import type { ActivityEntry } from '../lib/types.ts';
import type { ActivityFeed } from './useActivityStream.ts';
import type { useGraph } from './useGraph.ts';

/** Bulk imports fire hundreds of events; skip loading beyond this backlog. */
const MAX_QUEUED = 50;

/** Pulses the nodes that live events touch and keeps the graph up to date. */
export function useLiveGraph({ activity, api, graphHook, pulse, keepDeleted }: {
  activity: ActivityFeed;
  api: ApiClient;
  graphHook: ReturnType<typeof useGraph>;
  pulse: (nodeId: string) => void;
  /** Deleting archives an entity, so it stays visible with archived ones shown. */
  keepDeleted: boolean;
}) {
  const { subscribe } = activity;

  useEffect(() => {
    let cancelled = false;
    let running = false;
    const queue: ActivityEntry[] = [];
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const { graph } = graphHook;

    async function apply(entry: ActivityEntry) {
      const ids = touchedIds(entry);
      for (const id of ids) {
        if (graph.hasNode(id) && entry.operation !== 'update') continue;
        const { entity } = await api.getEntity(id);
        if (cancelled) return;
        graphHook.addNeighbours([entity], ids.find(other => other !== id));
        graphHook.updateLabel(entity);
      }
      const target = edgeTargetId(entry);
      if (target && entry.entity_id) {
        const { edges } = await api.listEdges(entry.entity_id);
        if (cancelled) return;
        graphHook.addEdges(edges.filter(edge => edge.target_id === target));
      }
      ids.forEach(id => pulse(id));
    }

    async function drain() {
      if (running) return;
      running = true;
      while (!cancelled) {
        const entry = queue.shift();
        if (!entry) break;
        // The entity may be gone again by now; the receipt is still shown.
        await apply(entry).catch(error => console.warn('Could not show activity', error));
      }
      running = false;
    }

    const unsubscribe = subscribe(entry => {
      const ids = touchedIds(entry);
      // Known nodes light up at once, whatever still needs loading.
      ids.filter(id => graph.hasNode(id)).forEach(id => pulse(id));
      if (removesEntity(entry)) {
        if (keepDeleted) return;
        const timer = setTimeout(() => {
          timers.delete(timer);
          ids.forEach(id => graphHook.removeNode(id));
        }, PULSE_MS);
        timers.add(timer);
        return;
      }
      const upToDate = entry.operation !== 'update' && entry.operation !== 'edge.create' &&
        ids.every(id => graph.hasNode(id));
      if (ids.length === 0 || upToDate || queue.length >= MAX_QUEUED) return;
      queue.push(entry);
      void drain();
    });

    return () => {
      cancelled = true;
      unsubscribe();
      timers.forEach(timer => clearTimeout(timer));
    };
  }, [subscribe, api, graphHook, pulse, keepDeleted]);
}
