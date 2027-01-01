import { useCallback, useEffect, useRef } from 'react';
import type Sigma from 'sigma';
import type Graph from 'graphology';
import { PULSE_MS, pulseStrength, styleEdge, styleNode, type GraphStyleState } from '../lib/graphStyle.ts';
import type { PathHighlight } from '../lib/graphPath.ts';

const REDUCED_MOTION_STRENGTH = 0.6;

/**
 * Focus dimming, path highlight and activity pulses, applied through Sigma's
 * reducers so the graph's own attributes stay untouched.
 */
export function useGraphStyling(
  sigmaRef: React.RefObject<Sigma | null>,
  graph: Graph,
  { focusId, path }: { focusId: string | null; path: PathHighlight | null }
) {
  const stateRef = useRef<GraphStyleState>({ focusId, path, hoveredId: null, pulses: new Map() });
  const pulseStartsRef = useRef(new Map<string, number>());
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const sigma = sigmaRef.current;
    if (!sigma) return;
    const state = stateRef.current;
    sigma.setSettings({
      zIndex: true,
      nodeReducer: (id, attrs) => styleNode(graph, state, id, attrs),
      edgeReducer: (id, attrs) => styleEdge(graph, state, graph.source(id), graph.target(id), attrs),
    });
    const onEnter = ({ node }: { node: string }) => {
      state.hoveredId = node;
      sigma.refresh({ partialGraph: { nodes: [node] }, skipIndexation: true });
    };
    const onLeave = ({ node }: { node: string }) => {
      state.hoveredId = null;
      if (graph.hasNode(node)) sigma.refresh({ partialGraph: { nodes: [node] }, skipIndexation: true });
    };
    sigma.on('enterNode', onEnter);
    sigma.on('leaveNode', onLeave);
    return () => {
      sigma.off('enterNode', onEnter);
      sigma.off('leaveNode', onLeave);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      pulseStartsRef.current.clear();
      state.pulses.clear();
    };
  }, [sigmaRef, graph]);

  useEffect(() => {
    stateRef.current.focusId = focusId;
    stateRef.current.path = path;
    sigmaRef.current?.refresh({ skipIndexation: true });
  }, [sigmaRef, focusId, path]);

  const pulse = useCallback((nodeId: string) => {
    const starts = pulseStartsRef.current;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    starts.set(nodeId, performance.now());

    const step = (now: number) => {
      const sigma = sigmaRef.current;
      frameRef.current = null;
      if (!sigma) return;
      const touched: string[] = [];
      for (const [id, start] of starts) {
        const strength = pulseStrength(Math.max(0, now - start));
        const active = now - start < PULSE_MS;
        if (active) {
          stateRef.current.pulses.set(id, reducedMotion ? REDUCED_MOTION_STRENGTH : strength);
        } else {
          starts.delete(id);
          stateRef.current.pulses.delete(id);
        }
        if (graph.hasNode(id)) touched.push(id);
      }
      if (touched.length > 0) {
        try {
          sigma.refresh({ partialGraph: { nodes: touched }, skipIndexation: true });
        } catch {
          // Sigma cannot repaint a node it has not drawn yet, and offers no way to ask.
          sigma.refresh();
        }
      }
      if (starts.size > 0) frameRef.current = requestAnimationFrame(step);
    };
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(step);
  }, [sigmaRef, graph]);

  return { pulse };
}
