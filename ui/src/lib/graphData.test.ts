import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api.ts';
import { loadHubEdges } from './graphData.ts';

function fakeApi(hubIds: string[], failing: string[] = []) {
  return {
    getGraphHubs: vi.fn(() => Promise.resolve({ hubs: hubIds.map(id => ({ id })) })),
    expandGraph: vi.fn((id: string) => failing.includes(id)
      ? Promise.reject(new Error('gone'))
      : Promise.resolve({ entities: [{ id }, { id: 'shared' }], edges: [{ id: `edge-${id}` }, { id: 'edge-shared' }] })),
  } as unknown as ApiClient;
}

describe('loadHubEdges', () => {
  it('merges the neighbourhoods of all hubs', async () => {
    const result = await loadHubEdges(fakeApi(['a', 'b']), { limit: 5 });
    expect(result.entities.map(e => e.id).sort()).toEqual(['a', 'b', 'shared']);
    expect(result.edges).toHaveLength(3);
    expect(result.complete).toBe(true);
  });

  it('is incomplete at the hub limit', async () => {
    expect((await loadHubEdges(fakeApi(['a', 'b']), { limit: 2 })).complete).toBe(false);
  });

  it('keeps going when one hub fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await loadHubEdges(fakeApi(['a', 'b'], ['a']), { limit: 5 });
    expect(result.edges.map(e => e.id)).toEqual(['edge-b', 'edge-shared']);
    expect(result.complete).toBe(false);
  });
});
