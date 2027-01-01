import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../lib/api.ts';
import type { GraphPath } from '../lib/types.ts';
import { usePathTrace } from './usePathTrace.ts';

const found = (id: string): GraphPath => ({ found: true, distance: 1, node_ids: [id], entities: [], edges: [] });
const none: GraphPath = { found: false, distance: null, node_ids: [], entities: [], edges: [] };

function setup(getGraphPath: (from: string, to: string, params: { max_depth: number }) => Promise<GraphPath>) {
  const api = { getGraphPath } as unknown as ApiClient;
  return renderHook(() => usePathTrace(api)).result;
}

describe('usePathTrace', () => {
  it('returns the path it found', async () => {
    const result = setup(() => Promise.resolve(found('x')));
    await act(async () => { expect(await result.current.run('a', 'b')).toEqual(found('x')); });
    expect(result.current.trace).toEqual({ status: 'found', path: found('x') });
  });

  it('reports no path after six hops, and server errors', async () => {
    const getGraphPath = vi.fn(() => Promise.resolve(none));
    const result = setup(getGraphPath);
    await act(async () => { await result.current.run('a', 'b'); });
    expect(getGraphPath).toHaveBeenCalledTimes(1);
    expect(getGraphPath).toHaveBeenCalledWith('a', 'b', { max_depth: 6 });
    expect(result.current.trace.status).toBe('none');

    getGraphPath.mockRejectedValueOnce(new Error('boom'));
    await act(async () => { await result.current.run('a', 'b'); });
    expect(result.current.trace).toEqual({ status: 'error', message: 'boom' });
  });

  it('ignores an answer that was overtaken by a newer request or cleared', async () => {
    let release: (path: GraphPath) => void = () => {};
    const result = setup(from => from === 'slow'
      ? new Promise(resolve => { release = resolve; })
      : Promise.resolve(found(from)));
    let slow: Promise<GraphPath | null> = Promise.resolve(null);
    act(() => { slow = result.current.run('slow', 'b'); });
    await act(async () => { await result.current.run('fast', 'b'); });
    release(found('slow'));
    await act(async () => { expect(await slow).toBeNull(); });
    expect(result.current.trace).toEqual({ status: 'found', path: found('fast') });
  });
});
