import { forceLink, forceManyBody, forceSimulation, forceX, forceY, forceZ } from 'd3-force-3d';

export type Point3 = [number, number, number];

export type Layout3dRequest = {
  ids: string[];
  links: Array<[source: string, target: string]>;
  /** Earlier positions; known nodes stay roughly in place. */
  previous: Record<string, Point3>;
};

export type Layout3dResult = { positions: Record<string, Point3> };

/** The simulation works in its own units; the scene is ten times smaller. */
const SCENE_SCALE = 0.1;

/** Force-directed layout over the graph's real edges. */
export function layoutGraph3d({ ids, links, previous }: Layout3dRequest): Layout3dResult {
  type Node = { id: string; x?: number; y?: number; z?: number };
  const nodes: Node[] = ids.map(id => {
    const at = previous[id];
    return at ? { id, x: at[0] / SCENE_SCALE, y: at[1] / SCENE_SCALE, z: at[2] / SCENE_SCALE } : { id };
  });
  const byId = new Map(nodes.map(node => [node.id, node]));
  const usable = links.filter(([source, target]) => source !== target && byId.has(source) && byId.has(target));

  // A new node starts beside a neighbour that already has a place.
  usable.forEach(([source, target], index) => {
    for (const [id, otherId] of [[source, target], [target, source]] as const) {
      const node = byId.get(id)!;
      const other = previous[otherId];
      if (node.x !== undefined || !other) continue;
      node.x = other[0] / SCENE_SCALE + 10 * Math.cos(index);
      node.y = other[1] / SCENE_SCALE + 10 * Math.sin(index);
      node.z = other[2] / SCENE_SCALE + 5 * Math.cos(index * 1.7);
    }
  });

  const warm = nodes.some(node => previous[node.id]);
  const ticks = Math.round(Math.max(60, Math.min(300, 450_000 / Math.max(nodes.length, 1))));
  const link = forceLink<Node, { source: string; target: string }>(
    usable.map(([source, target]) => ({ source, target }))
  ).id(node => node.id).distance(30);

  forceSimulation(nodes, 3)
    .stop()
    .force('link', link)
    .force('charge', forceManyBody().strength(-60).distanceMax(500))
    // A light pull keeps unconnected parts in view.
    .force('x', forceX().strength(0.04))
    .force('y', forceY().strength(0.04))
    .force('z', forceZ().strength(0.04))
    .alpha(warm ? 0.3 : 1)
    .alphaDecay(1 - 0.001 ** (1 / ticks))
    .tick(ticks);

  const positions: Record<string, Point3> = {};
  for (const { id, x = 0, y = 0, z = 0 } of nodes) {
    positions[id] = [x * SCENE_SCALE, y * SCENE_SCALE, z * SCENE_SCALE];
  }
  return { positions };
}
