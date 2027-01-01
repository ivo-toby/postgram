import { describe, expect, it } from 'vitest';
import { buildPathSteps, pathHighlightOf } from './graphPath.ts';
import type { Edge, GraphPath } from './types.ts';

function edge(source_id: string, target_id: string, relation: string): Edge {
  return { id: `${source_id}-${relation}-${target_id}`, source_id, target_id, relation, confidence: 1, source: null, metadata: {}, created_at: '' };
}

const path: GraphPath = {
  found: true,
  distance: 2,
  node_ids: ['a', 'b', 'c'],
  entities: [{ id: 'a', type: 'person', content: 'A', metadata: {} }, { id: 'c', type: 'project', content: 'C', metadata: {} }],
  edges: [edge('a', 'b', 'involves'), edge('a', 'b', 'mentions'), edge('b', 'a', 'knows'), edge('c', 'b', 'part_of')],
};

describe('buildPathSteps', () => {
  it('orders steps, merges parallel relations and marks reversed hops', () => {
    expect(buildPathSteps(path).map(s => [s.id, s.entity?.content ?? null, s.hop])).toEqual([
      ['a', 'A', null],
      ['b', null, { relations: ['involves', 'mentions'], forward: true }],
      ['c', 'C', { relations: ['part_of'], forward: false }],
    ]);
  });
});

describe('pathHighlightOf', () => {
  it('covers each hop regardless of direction', () => {
    expect(pathHighlightOf(path).pairs).toEqual(new Set(['a|b', 'b|c']));
    expect(pathHighlightOf({ ...path, node_ids: ['c', 'b', 'a'] }).pairs).toEqual(new Set(['a|b', 'b|c']));
  });
});
