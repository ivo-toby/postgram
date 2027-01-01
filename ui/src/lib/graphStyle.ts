import type Graph from 'graphology';
import { pairKey, type PathHighlight } from './graphPath.ts';

export const GRAPH_BACKGROUND = '#030712';
export const PATH_COLOR = '#22D3EE';
export const FOCUS_EDGE_COLOR = '#93C5FD';
export const EDGE_COLOR = '#374151';
export const PULSE_COLOR = '#FFFFFF';
export const PULSE_MS = 3_000;
const DIM_STRENGTH = 0.15;

export type GraphStyleState = {
  focusId: string | null;
  path: PathHighlight | null;
  hoveredId: string | null;
  /** Node id to pulse strength, 0..1. */
  pulses: Map<string, number>;
};

export function mixColors(from: string, to: string, amount: number): string {
  const parse = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const a = parse(from);
  const b = parse(to);
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Blends towards the canvas background. Sigma blends translucent colours
 * additively where nodes overlap, so mixing gives an even result.
 */
export function dimColor(color: string): string {
  return mixColors(GRAPH_BACKGROUND, color, DIM_STRENGTH);
}

/** Pulse strength for an event of a given age: two beats that fade out. */
export function pulseStrength(ageMs: number): number {
  if (ageMs < 0 || ageMs >= PULSE_MS) return 0;
  const t = ageMs / PULSE_MS;
  return Math.abs(Math.cos(t * Math.PI * 3)) * (1 - t * 0.6);
}

type Attrs = Record<string, unknown>;

/** A focused node that is not loaded must not dim everything else. */
function loadedFocus(graph: Graph, { focusId }: GraphStyleState): string | null {
  return focusId && graph.hasNode(focusId) ? focusId : null;
}

export function styleNode(graph: Graph, state: GraphStyleState, id: string, attrs: Attrs): Attrs {
  const { path, hoveredId, pulses } = state;
  const focusId = loadedFocus(graph, state);
  let { color, size, hidden } = attrs as { color: string; size: number; hidden: boolean };
  const style: Attrs = { ...attrs };
  let lit = true;

  if (path) lit = path.nodes.has(id);
  else if (focusId) lit = id === focusId || graph.areNeighbors(focusId, id);

  if (path && lit) {
    color = PATH_COLOR;
    size *= 1.3;
    hidden = false;
    style.forceLabel = true;
    style.labelColor = '#FFFFFF';
    style.zIndex = 2;
  } else if (!path && id === focusId) {
    size *= 1.3;
    hidden = false;
    style.forceLabel = true;
    style.labelColor = '#FFFFFF';
    style.zIndex = 2;
  } else if (!lit) {
    color = dimColor(color);
    if (id !== hoveredId) style.label = null;
    style.zIndex = 0;
  } else {
    style.zIndex = 1;
  }

  const pulse = pulses.get(id);
  if (pulse !== undefined) {
    color = mixColors(attrs.color as string, PULSE_COLOR, pulse * 0.85);
    size = Math.max(size, 8) * (1 + pulse * 0.9);
    style.label = attrs.label;
    style.forceLabel = true;
    style.labelColor = '#FFFFFF';
    style.zIndex = 3;
  }
  return { ...style, color, size, hidden };
}

export function styleEdge(graph: Graph, state: GraphStyleState, source: string, target: string, attrs: Attrs): Attrs {
  if (state.path) {
    if (state.path.pairs.has(pairKey(source, target))) {
      return { ...attrs, color: PATH_COLOR, size: 4, hidden: false, zIndex: 2 };
    }
    return { ...attrs, color: dimColor(attrs.color as string), zIndex: 0 };
  }
  const focusId = loadedFocus(graph, state);
  if (focusId) {
    if (source === focusId || target === focusId) {
      return { ...attrs, color: FOCUS_EDGE_COLOR, zIndex: 1 };
    }
    return { ...attrs, color: dimColor(attrs.color as string), zIndex: 0 };
  }
  return attrs;
}
