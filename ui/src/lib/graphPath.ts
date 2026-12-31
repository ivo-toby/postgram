import type { GraphNeighbour, GraphPath } from './types.ts';

export type PathHop = {
  relations: string[];
  /** False when the stored edge points against the direction of travel. */
  forward: boolean;
};

export type PathStep = {
  id: string;
  entity: GraphNeighbour | null;
  /** The hop that leads to this step; null for the first one. */
  hop: PathHop | null;
};

/** Order-independent key for the two ends of an edge. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function buildPathSteps(path: GraphPath): PathStep[] {
  const entities = new Map(path.entities.map(entity => [entity.id, entity]));
  return path.node_ids.map((id, index) => {
    const previous = path.node_ids[index - 1];
    let hop: PathHop | null = null;
    if (previous !== undefined) {
      const forward = path.edges.filter(e => e.source_id === previous && e.target_id === id);
      const backward = path.edges.filter(e => e.source_id === id && e.target_id === previous);
      const used = forward.length > 0 ? forward : backward;
      hop = {
        relations: [...new Set(used.map(edge => edge.relation))],
        forward: forward.length > 0,
      };
    }
    return { id, entity: entities.get(id) ?? null, hop };
  });
}

export type PathHighlight = { nodes: Set<string>; pairs: Set<string> };

export function pathHighlightOf(path: GraphPath): PathHighlight {
  const pairs = new Set<string>();
  for (let i = 1; i < path.node_ids.length; i += 1) {
    pairs.add(pairKey(path.node_ids[i - 1]!, path.node_ids[i]!));
  }
  return { nodes: new Set(path.node_ids), pairs };
}
