import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ApiClient } from '../lib/api.ts';
import { loadHubEdges } from '../lib/graphData.ts';
import type { Layout3dRequest, Layout3dResult, Point3 } from '../lib/layout3d.ts';
import type { Edge, GraphHub, GraphNeighbour } from '../lib/types.ts';

/** The server's maximum, so small graphs load completely. */
const HUB_LIMIT = 100;
/** Groups bursts of live edges into one layout run. */
const LAYOUT_DELAY_MS = 200;

type Data = { nodes: Map<string, GraphNeighbour>; edges: Map<string, Edge> };
const EMPTY: Data = { nodes: new Map(), edges: new Map() };

/** Real Postgram edges laid out in 3D. Loads on first use. */
export function useKnowledgeGraph(api: ApiClient, enabled: boolean) {
  const [data, setData] = useState<Data>(EMPTY);
  const [hubs, setHubs] = useState<GraphHub[]>([]);
  const [complete, setComplete] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [positions, setPositions] = useState<Map<string, THREE.Vector3>>(new Map());
  const positionsRef = useRef(positions);
  const dataRef = useRef(data);
  dataRef.current = data;

  const add = useCallback((nodes: GraphNeighbour[], edges: Edge[]) => {
    setData(prev => {
      const newNodes = nodes.filter(node => !prev.nodes.has(node.id));
      const newEdges = edges.filter(edge => !prev.edges.has(edge.id));
      if (newNodes.length === 0 && newEdges.length === 0) return prev; // no new layout needed
      return {
        nodes: new Map([...prev.nodes, ...newNodes.map(node => [node.id, node] as const)]),
        edges: new Map([...prev.edges, ...newEdges.map(edge => [edge.id, edge] as const)]),
      };
    });
  }, []);

  const remove = useCallback((id: string) => {
    setData(prev => {
      if (!prev.nodes.has(id)) return prev;
      const nodes = new Map(prev.nodes);
      nodes.delete(id);
      return {
        nodes,
        edges: new Map([...prev.edges].filter(([, edge]) => edge.source_id !== id && edge.target_id !== id)),
      };
    });
  }, []);

  const has = useCallback((id: string) => dataRef.current.nodes.has(id), []);

  const expand = useCallback(async (id: string) => {
    const result = await api.expandGraph(id, { depth: 1 });
    add(result.entities, result.edges);
  }, [api, add]);

  useEffect(() => {
    if (!enabled || loaded) return;
    let cancelled = false;
    setError(null);
    loadHubEdges(api, { limit: HUB_LIMIT, isCancelled: () => cancelled }).then(result => {
      if (cancelled) return;
      setHubs(result.hubs);
      setComplete(result.complete);
      add([...result.hubs, ...result.entities], result.edges);
      setLoaded(true);
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load the graph');
    });
    return () => { cancelled = true; };
  }, [api, enabled, loaded, add]);

  useEffect(() => {
    if (!enabled || data.nodes.size === 0) return;
    let worker: Worker | null = null;
    const timer = setTimeout(() => {
      worker = new Worker(new URL('../workers/layout3d.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<Layout3dResult>) => {
        const next = new Map(Object.entries(event.data.positions).map(
          ([id, point]) => [id, new THREE.Vector3(...point)] as const
        ));
        positionsRef.current = next;
        setPositions(next);
        worker?.terminate();
      };
      worker.onerror = event => setError(event.message || 'The 3D layout failed');
      const previous: Record<string, Point3> = {};
      positionsRef.current.forEach((point, id) => { previous[id] = [point.x, point.y, point.z]; });
      const request: Layout3dRequest = {
        ids: [...data.nodes.keys()],
        links: [...data.edges.values()].map(edge => [edge.source_id, edge.target_id]),
        previous,
      };
      worker.postMessage(request);
    }, LAYOUT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [enabled, data]);

  const loading = enabled && !error && (!loaded || (data.nodes.size > 0 && positions.size === 0));
  return useMemo(
    () => ({ nodes: data.nodes, edges: data.edges, positions, hubs, complete, loading, error, add, remove, has, expand }),
    [data, positions, hubs, complete, loading, error, add, remove, has, expand]
  );
}
