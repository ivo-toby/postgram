import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../lib/api.ts';
import type { Layout3dRequest } from '../lib/layout3d.ts';
import type { Edge, GraphNeighbour } from '../lib/types.ts';
import { useKnowledgeGraph } from './useKnowledgeGraph.ts';

class FakeWorker {
  static all: FakeWorker[] = [];
  request: Layout3dRequest | null = null;
  terminated = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(request: Layout3dRequest) { this.request = request; }
  terminate() { this.terminated = true; }
  finish() {
    const positions = Object.fromEntries(this.request!.ids.map(id => [id, [1, 2, 3]]));
    this.onmessage?.({ data: { positions } });
  }
}

const node = (id: string) => ({ id, type: 'memory', content: id, metadata: {} }) as GraphNeighbour;
const edge = (id: string, source_id: string, target_id: string) =>
  ({ id, source_id, target_id, relation: 'r' }) as unknown as Edge;

async function setup() {
  const api = {
    getGraphHubs: vi.fn(() => Promise.resolve({ hubs: [node('a')] })),
    expandGraph: vi.fn(() => Promise.resolve({ entities: [node('a'), node('b')], edges: [edge('ab', 'a', 'b')] })),
  };
  const hook = renderHook(({ enabled }) => useKnowledgeGraph(api as unknown as ApiClient, enabled), {
    initialProps: { enabled: true },
  });
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await wait(0); // the load
  await wait(300); // the delay before the layout
  return { api, wait, ...hook };
}

describe('useKnowledgeGraph', () => {
  beforeEach(() => {
    FakeWorker.all = [];
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('finishes a running layout and then runs once more for everything that changed', async () => {
    const { result, wait } = await setup();
    const [first] = FakeWorker.all;
    for (const id of ['c', 'd', 'e']) {
      act(() => result.current.add([node(id)], []));
      await wait(300);
    }
    expect(FakeWorker.all).toHaveLength(1);
    expect(first.terminated).toBe(false);

    act(() => first.finish());
    expect(result.current.positions.size).toBe(2);
    await wait(300);
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[1].request!.ids).toEqual(['a', 'b', 'c', 'd', 'e']);
    act(() => FakeWorker.all[1].finish());
    await wait(1_000);
    expect(FakeWorker.all).toHaveLength(2);
  });

  it('stops the layout while hidden and catches up when shown again', async () => {
    const { api, result, rerender, wait } = await setup();
    rerender({ enabled: false });
    expect(FakeWorker.all[0].terminated).toBe(true);
    act(() => result.current.add([node('c')], []));
    await wait(300);
    expect(FakeWorker.all).toHaveLength(1);

    rerender({ enabled: true });
    await wait(300);
    expect(FakeWorker.all[1].request!.ids).toEqual(['a', 'b', 'c']);
    expect(api.getGraphHubs).toHaveBeenCalledTimes(1);
  });

  it('replaces the edges of one entity and skips edges to unknown ones', async () => {
    const { result } = await setup();
    act(() => result.current.add([node('c')], [edge('bc', 'b', 'c')]));
    act(() => result.current.syncEdges('a', [edge('ac', 'a', 'c'), edge('ax', 'a', 'x')]));
    expect([...result.current.edges.keys()].sort()).toEqual(['ac', 'bc']);
  });
});
