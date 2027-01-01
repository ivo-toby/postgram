import { useEffect } from 'react';
import type { ApiClient } from '../lib/api.ts';
import { changesEdges, edgeTargetId, entityIdOf, newestTargetId, removesEntity, touchedIds } from '../lib/activity.ts';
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
  /** Replaces the drawn edges of one entity; edges to unknown nodes are skipped. */
  syncEdges: (id: string, edges: Edge[]) => void;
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

    /** Makes sure the entity is shown; false when it is archived and hidden. */
    async function show(id: string, refresh: boolean, nearId?: string): Promise<boolean> {
      if (target.hasNode(id) && !refresh) return true;
      const { entity } = await api.getEntity(id);
      if (cancelled) return false;
      if (entity.status === 'archived' && !keepDeleted) {
        target.removeNode(id);
        return false;
      }
      target.putEntity(entity, nearId);
      return true;
    }

    async function apply(entry: ActivityEntry) {
      const id = entityIdOf(entry);
      if (!id) return;
      const erased = entry.operation === 'edge.delete';
      if (erased && !target.hasNode(id)) return;
      let targetId = edgeTargetId(entry);
      if (!await show(id, entry.operation === 'update', targetId ?? undefined)) return;
      if (changesEdges(entry)) {
        // Reloading the edges works without the details, which can be missing.
        const { edges } = await api.listEdges(id);
        if (cancelled) return;
        if (!erased) {
          targetId ??= newestTargetId(entry, edges);
          if (targetId) await show(targetId, false, id);
          if (cancelled) return;
        }
        target.syncEdges(id, edges);
      }
      pulse(id);
      if (targetId && target.hasNode(targetId)) pulse(targetId);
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
      const upToDate = entry.operation !== 'update' && !changesEdges(entry) &&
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
