import { useEffect } from 'react';
import type { ApiClient } from '../lib/api.ts';
import { edgeTargetId, removesEntity, touchedIds } from '../lib/activity.ts';
import { PULSE_MS } from '../lib/graphStyle.ts';
import type { ActivityEntry, Edge, Entity } from '../lib/types.ts';
import type { ActivityFeed } from './useActivityStream.ts';

/** Bulk imports fire hundreds of events; skip loading beyond this backlog. */
const MAX_QUEUED = 50;

/** The 2D canvas and the 3D scene each keep their own graph. Pass a stable object. */
export type LiveGraphTarget = {
  hasNode: (id: string) => boolean;
  /** Adds the entity, or refreshes it when it is already there. */
  putEntity: (entity: Entity, nearId?: string) => void;
  addEdges: (edges: Edge[]) => void;
  removeNode: (id: string) => void;
};

/** Pulses the nodes that live events touch and keeps the graph up to date. */
export function useLiveGraph({ activity, api, target, pulse, keepDeleted }: {
  activity: ActivityFeed;
  api: ApiClient;
  target: LiveGraphTarget;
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

    async function apply(entry: ActivityEntry) {
      const ids = touchedIds(entry);
      for (const id of ids) {
        if (target.hasNode(id) && entry.operation !== 'update') continue;
        const { entity } = await api.getEntity(id);
        if (cancelled) return;
        target.putEntity(entity, ids.find(other => other !== id));
      }
      const targetId = edgeTargetId(entry);
      if (targetId && entry.entity_id) {
        const { edges } = await api.listEdges(entry.entity_id);
        if (cancelled) return;
        target.addEdges(edges.filter(edge => edge.target_id === targetId));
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
      ids.filter(id => target.hasNode(id)).forEach(id => pulse(id));
      if (removesEntity(entry)) {
        if (keepDeleted) return;
        const timer = setTimeout(() => {
          timers.delete(timer);
          ids.forEach(id => target.removeNode(id));
        }, PULSE_MS);
        timers.add(timer);
        return;
      }
      const upToDate = entry.operation !== 'update' && entry.operation !== 'edge.create' &&
        ids.every(id => target.hasNode(id));
      if (ids.length === 0 || upToDate || queue.length >= MAX_QUEUED) return;
      queue.push(entry);
      void drain();
    });

    return () => {
      cancelled = true;
      unsubscribe();
      timers.forEach(timer => clearTimeout(timer));
    };
  }, [subscribe, api, target, pulse, keepDeleted]);
}
