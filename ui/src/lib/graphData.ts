import type { ApiClient } from './api.ts';
import type { Edge, GraphHub, GraphNeighbour } from './types.ts';

export type HubEdges = {
  hubs: GraphHub[];
  entities: GraphNeighbour[];
  edges: Edge[];
  /** False when edges between lower-degree nodes may be missing. */
  complete: boolean;
};

const CONCURRENCY = 4;

/**
 * The API has no "all edges" endpoint, so the graph skeleton comes from
 * expanding the best-connected entities one hop. Fewer hubs than asked for
 * means every connected entity was expanded, so the edge set is complete.
 */
export async function loadHubEdges(
  api: ApiClient,
  { limit, isCancelled = () => false, onHubs }: {
    limit: number;
    isCancelled?: () => boolean;
    onHubs?: (hubs: GraphHub[]) => void;
  }
): Promise<HubEdges> {
  const { hubs } = await api.getGraphHubs({ limit });
  if (!isCancelled()) onHubs?.(hubs);
  const entities = new Map<string, GraphNeighbour>();
  const edges = new Map<string, Edge>();
  const pending = [...hubs];
  let failed = 0;

  async function worker() {
    while (!isCancelled()) {
      const hub = pending.shift();
      if (!hub) return;
      try {
        const data = await api.expandGraph(hub.id, { depth: 1 });
        for (const entity of data.entities) entities.set(entity.id, entity);
        for (const edge of data.edges) edges.set(edge.id, edge);
      } catch (error) {
        // One hub can vanish between the two calls; keep the others.
        failed += 1;
        console.warn('Failed to expand hub', hub.id, error);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return {
    hubs,
    entities: [...entities.values()],
    edges: [...edges.values()],
    complete: hubs.length < limit && failed === 0,
  };
}
