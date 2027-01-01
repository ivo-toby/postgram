import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '../lib/api.ts';
import type { ActivityEntry } from '../lib/types.ts';
import { useActivityStream } from './useActivityStream.ts';

function entry(id: string, second: number): ActivityEntry {
  return {
    id,
    operation: 'store',
    entity_id: `entity-${id}`,
    entity_type: 'memory',
    client_name: 'claude-code',
    details: {},
    timestamp: new Date(Date.UTC(2026, 11, 31, 10, 0, second)).toISOString(),
  };
}

type StreamHandlers = Parameters<ApiClient['streamActivity']>[0];

function fakeApi(backlog: ActivityEntry[]) {
  const connections: Array<{
    handlers: StreamHandlers;
    close: () => void;
    fail: (error: Error) => void;
  }> = [];
  const listActivity = vi.fn(() => Promise.resolve({ entries: backlog }));
  const streamActivity = vi.fn(
    (handlers: StreamHandlers) =>
      new Promise<void>((resolve, reject) => {
        connections.push({ handlers, close: resolve, fail: reject });
      })
  );
  return { api: { listActivity, streamActivity } as unknown as ApiClient, connections, listActivity };
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

describe('useActivityStream', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not connect while disabled', () => {
    const { api, connections } = fakeApi([]);
    const { result } = renderHook(() => useActivityStream(api, false));
    expect(connections).toHaveLength(0);
    expect(result.current.status).toBe('idle');
  });

  it('merges backlog and live entries newest first, notifying only for live ones', async () => {
    const { api, connections, listActivity } = fakeApi([entry('2', 2), entry('1', 1)]);
    const { result } = renderHook(() => useActivityStream(api, true));
    const listener = vi.fn();
    act(() => { result.current.subscribe(listener); });

    act(() => connections[0].handlers.onOpen?.());
    act(() => connections[0].handlers.onEntry(entry('3', 3)));
    act(() => connections[0].handlers.onEntry(entry('2', 2)));
    await flush();

    expect(listActivity).toHaveBeenCalledWith({ limit: 20 });
    expect(result.current.status).toBe('live');
    expect(result.current.entries.map(e => e.id)).toEqual(['3', '2', '1']);
    expect(listener.mock.calls.map(([received]) => (received as ActivityEntry).id)).toEqual(['3', '2']);
  });

  it('reconnects with a growing delay after the stream drops', async () => {
    const { api, connections } = fakeApi([]);
    const { result } = renderHook(() => useActivityStream(api, true));

    connections[0].close();
    await flush();
    expect(result.current.status).toBe('reconnecting');
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(connections).toHaveLength(2);

    connections[1].fail(new Error('network'));
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(connections).toHaveLength(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(connections).toHaveLength(3);
  });

  it('stops retrying when the server does not offer the stream', async () => {
    const { api, connections } = fakeApi([]);
    const { result } = renderHook(() => useActivityStream(api, true));

    connections[0].fail(new ApiError('Not found', 404));
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });

    expect(result.current.status).toBe('unavailable');
    expect(connections).toHaveLength(1);
  });

  it('aborts the stream on unmount', () => {
    const { api, connections } = fakeApi([]);
    const { unmount } = renderHook(() => useActivityStream(api, true));
    unmount();
    expect(connections[0].handlers.signal.aborted).toBe(true);
  });
});
