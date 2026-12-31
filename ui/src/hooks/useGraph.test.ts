import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Edge, Entity, GraphHub } from '../lib/types.ts';
import { useGraph } from './useGraph.ts';

const node = (id: string, type = 'memory') => ({ id, type, content: id, metadata: {} }) as unknown as Entity;
const edge = (id: string, source_id: string, target_id: string, relation = 'mentions') =>
  ({ id, source_id, target_id, relation, confidence: 1, source: null }) as Edge;

function setup() {
  return renderHook(() => useGraph()).result.current;
}

describe('useGraph', () => {
  it('grows nodes as edges arrive, and by server degree for hubs', () => {
    const store = setup();
    store.addEntities([node('a'), node('b'), node('hub')]);
    const before = store.graph.getNodeAttribute('a', 'size') as number;
    store.addEdges([edge('e1', 'a', 'b')]);
    store.addHubs([{ ...node('hub'), degree: 50 } as unknown as GraphHub]);

    const connected = store.graph.getNodeAttribute('a', 'size') as number;
    expect(connected).toBeGreaterThan(before);
    expect(store.graph.getNodeAttribute('hub', 'size')).toBeGreaterThan(connected);
  });

  it('applies active filters to nodes and edges added later', () => {
    const store = setup();
    store.setHiddenTypes(new Set(['task']));
    store.setHiddenRelations(new Set(['mentions']));
    store.addEntities([node('a'), node('t', 'task')]);
    store.addEdges([edge('e1', 'a', 't'), edge('e2', 't', 'a', 'involves')]);

    expect(store.graph.getNodeAttribute('t', 'hidden')).toBe(true);
    expect(store.graph.getNodeAttribute('a', 'hidden')).toBe(false);
    expect(store.graph.getEdgeAttribute('e1', 'hidden')).toBe(true);
    expect(store.graph.getEdgeAttribute('e2', 'hidden')).toBe(false);

    store.setHiddenTypes(new Set());
    expect(store.graph.getNodeAttribute('t', 'hidden')).toBe(false);
  });

  it('places expanded neighbours near their origin', () => {
    const store = setup();
    store.addEntities([node('a')]);
    store.graph.setNodeAttribute('a', 'x', 1000);
    store.addNeighbours([node('b')], 'a');
    expect(Math.abs((store.graph.getNodeAttribute('b', 'x') as number) - 1000)).toBeLessThanOrEqual(5);
  });
});
