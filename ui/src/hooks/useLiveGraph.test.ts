import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../lib/api.ts';
import type { ActivityEntry, Entity } from '../lib/types.ts';
import type { ActivityListener } from './useActivityStream.ts';
import { useGraph } from './useGraph.ts';
import { useLiveGraph } from './useLiveGraph.ts';

const node = (id: string, content = id) => ({ id, type: 'memory', content, metadata: {} }) as unknown as Entity;
const event = (operation: string, entity_id: string | null, details = {}): ActivityEntry =>
  ({ id: operation, operation, entity_id, entity_type: 'memory', client_name: 'x', details, timestamp: '2027-01-01T12:00:00.000Z' });
const edge = (id: string, source_id: string, target_id: string, created_at = '2027-01-01T11:00:00.000Z') =>
  ({ id, source_id, target_id, relation: 'r', created_at });

function setup(keepDeleted = false) {
  let emit: ActivityListener = () => {};
  const subscribe = (listener: ActivityListener) => { emit = listener; return () => {}; };
  const api = {
    getEntity: vi.fn((id: string) => Promise.resolve({ entity: node(id, `fresh ${id}`) })),
    listEdges: vi.fn(() => Promise.resolve({
      edges: [edge('later', 'a', 'd', '2027-01-01T12:30:00.000Z'), edge('e', 'a', 'b'), edge('f', 'a', 'c', '2027-01-01T10:00:00.000Z')],
    })),
  };
  const pulse = vi.fn();
  const { result } = renderHook(() => {
    const graphHook = useGraph();
    useLiveGraph({ activity: { subscribe } as never, api: api as unknown as ApiClient, target: graphHook, pulse, keepDeleted });
    return graphHook;
  });
  result.current.addEntities([node('a')]);
  const send = (entry: ActivityEntry) => act(async () => { emit(entry); await vi.advanceTimersByTimeAsync(0); });
  return { graph: result.current.graph, api, pulse, send };
}

describe('useLiveGraph', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('pulses a known node without fetching it', async () => {
    const { api, pulse, send } = setup();
    await send(event('task_complete', 'a'));
    expect(pulse).toHaveBeenCalledWith('a');
    expect(api.getEntity).not.toHaveBeenCalled();
  });

  it('adds a stored entity that was not loaded, then pulses it', async () => {
    const { graph, pulse, send } = setup();
    await send(event('store', 'new'));
    expect(graph.hasNode('new')).toBe(true);
    expect(pulse).toHaveBeenCalledWith('new');
  });

  it('draws a new edge with its missing end', async () => {
    const { graph, pulse, send } = setup();
    await send(event('edge.create', 'a', { targetId: 'b', relation: 'r' }));
    expect(graph.edges()).toEqual(['e']);
    expect(pulse).toHaveBeenCalledWith('b');
  });

  it('draws a new edge when the server leaves out the details', async () => {
    const { graph, api, pulse, send } = setup();
    await send(event('edge.create', 'a'));
    expect(graph.edges()).toEqual(['e']);
    expect(api.getEntity.mock.calls).toEqual([['b']]); // not every neighbour
    expect(pulse).toHaveBeenCalledWith('b');
  });

  it('erases a deleted edge without loading its ends', async () => {
    const { graph, api, send } = setup();
    await send(event('edge.create', 'a', { targetId: 'b' }));
    api.getEntity.mockClear();
    api.listEdges.mockResolvedValue({ edges: [] });
    await send(event('edge.delete', 'a', { targetId: 'b' }));
    expect(graph.edges()).toEqual([]);
    await send(event('edge.delete', 'unknown', { targetId: 'other' }));
    expect(api.getEntity).not.toHaveBeenCalled();
  });

  it('ignores workspace actions, whose id is not an entity', async () => {
    const { api, pulse, send } = setup();
    await send({ ...event('workspace_create', 'w'), entity_type: null });
    expect(api.getEntity).not.toHaveBeenCalled();
    expect(pulse).not.toHaveBeenCalled();
  });

  it('drops an entity that an update archived, unless archived ones are shown', async () => {
    for (const keep of [false, true]) {
      const { graph, api, send } = setup(keep);
      api.getEntity.mockImplementation((id: string) => Promise.resolve({ entity: { ...node(id), status: 'archived' } }));
      await send(event('update', 'a'));
      await send(event('update', 'new'));
      expect(graph.nodes()).toEqual(keep ? ['a', 'new'] : []);
    }
  });

  it('refreshes the label after an update', async () => {
    const { graph, send } = setup();
    await send(event('update', 'a'));
    expect(graph.getNodeAttribute('a', 'label')).toBe('fresh a');
  });

  it('removes a deleted node after its pulse, unless archived ones are shown', async () => {
    for (const keep of [false, true]) {
      const { graph, send } = setup(keep);
      await send(event('delete', 'a'));
      expect(graph.hasNode('a')).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      expect(graph.hasNode('a')).toBe(keep);
    }
  });
});
