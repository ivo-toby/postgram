import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../lib/api.ts';
import type { ActivityEntry, Entity } from '../lib/types.ts';
import type { ActivityListener } from './useActivityStream.ts';
import { useGraph } from './useGraph.ts';
import { useLiveGraph } from './useLiveGraph.ts';

const node = (id: string, content = id) => ({ id, type: 'memory', content, metadata: {} }) as unknown as Entity;
const event = (operation: string, entity_id: string | null, details = {}): ActivityEntry =>
  ({ id: operation, operation, entity_id, entity_type: 'memory', client_name: 'x', details, timestamp: '' });

function setup(keepDeleted = false) {
  let emit: ActivityListener = () => {};
  const subscribe = (listener: ActivityListener) => { emit = listener; return () => {}; };
  const api = {
    getEntity: vi.fn((id: string) => Promise.resolve({ entity: node(id, `fresh ${id}`) })),
    listEdges: vi.fn(() => Promise.resolve({ edges: [{ id: 'e', source_id: 'a', target_id: 'b', relation: 'r' }, { id: 'f', source_id: 'a', target_id: 'c', relation: 'r' }] })),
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
