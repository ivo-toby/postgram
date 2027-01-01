import { act, renderHook } from '@testing-library/react';
import Graph from 'graphology';
import type Sigma from 'sigma';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PULSE_MS } from '../lib/graphStyle.ts';
import { useGraphStyling } from './useGraphStyling.ts';

/** Like Sigma: a new node has display data at once, but can only be repainted after a full refresh. */
function fakeSigma(graph: Graph) {
  let drawn = new Set<string>();
  return {
    setSettings: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    getNodeDisplayData: (id: string) => (graph.hasNode(id) ? {} : undefined),
    refresh: vi.fn((options?: { partialGraph?: { nodes: string[] } }) => {
      if (!options?.partialGraph) { drawn = new Set(graph.nodes()); return; }
      for (const id of options.partialGraph.nodes) {
        if (!drawn.has(id)) throw new Error(`Sigma: node "${id}" can't be repaint`);
      }
    }),
  };
}

describe('useGraphStyling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom's own clock and frames ignore the fake timers.
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) =>
      window.setTimeout(() => frame(Date.now()), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('pulses a node that was added a moment ago, without repainting everything each frame', () => {
    const graph = new Graph();
    const sigma = fakeSigma(graph);
    const ref = { current: sigma as unknown as Sigma };
    const { result } = renderHook(() => useGraphStyling(ref, graph, { focusId: null, path: null }));

    graph.addNode('new');
    sigma.refresh.mockClear();
    act(() => { result.current.pulse('new'); });
    act(() => { vi.advanceTimersByTime(PULSE_MS + 100); });

    const full = sigma.refresh.mock.calls.filter(([options]) => !options?.partialGraph);
    expect(full).toHaveLength(1);
    const repaints = sigma.refresh.mock.calls.length;
    expect(repaints).toBeGreaterThan(10);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(sigma.refresh).toHaveBeenCalledTimes(repaints);
  });
});
