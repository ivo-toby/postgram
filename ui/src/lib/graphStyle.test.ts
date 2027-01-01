import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import {
  dimColor, mixColors, PATH_COLOR, PULSE_MS, pulseStrength, styleEdge, styleNode, type GraphStyleState,
} from './graphStyle.ts';

const attrs = { color: '#ff0000', size: 10, hidden: false, label: 'Node' };

function setup(state: Partial<GraphStyleState>) {
  const graph = new Graph({ type: 'directed' });
  for (const id of ['a', 'b', 'c']) graph.addNode(id);
  graph.addEdge('b', 'a');
  const full: GraphStyleState = { focusId: null, path: null, hoveredId: null, pulses: new Map(), ...state };
  return {
    node: (id: string, over = {}) => styleNode(graph, full, id, { ...attrs, ...over }),
    edge: (s: string, t: string) => styleEdge(graph, full, s, t, { color: '#ff0000', size: 1, hidden: false }),
  };
}

describe('graph highlighting', () => {
  it('leaves nodes and edges alone without focus or path', () => {
    const style = setup({});
    expect(style.node('a')).toMatchObject(attrs);
    expect(style.edge('b', 'a')).toMatchObject({ color: '#ff0000', size: 1 });
  });

  it('keeps the focused node and direct neighbours lit and dims the rest', () => {
    const style = setup({ focusId: 'a' });
    expect(style.node('a')).toMatchObject({ color: '#ff0000', forceLabel: true });
    expect(style.node('b')).toMatchObject({ color: '#ff0000', label: 'Node' });
    expect(style.node('c')).toMatchObject({ color: dimColor('#ff0000'), label: null });
    expect(style.edge('b', 'c').color).toBe(dimColor('#ff0000'));
  });

  it('does not dim everything when the focused node is not loaded', () => {
    const style = setup({ focusId: 'missing' });
    expect(style.node('a').color).toBe('#ff0000');
    expect(style.edge('b', 'a').color).toBe('#ff0000');
  });

  it('gives a path precedence over focus and reveals filtered path nodes', () => {
    const style = setup({ focusId: 'c', path: { nodes: new Set(['a', 'b']), pairs: new Set(['a|b']) } });
    expect(style.node('a', { hidden: true })).toMatchObject({ color: PATH_COLOR, hidden: false });
    expect(style.node('c').color).toBe(dimColor('#ff0000'));
    expect(style.edge('b', 'a')).toMatchObject({ color: PATH_COLOR, size: 4 });
  });

  it('labels a dimmed node while it is hovered', () => {
    expect(setup({ focusId: 'a', hoveredId: 'c' }).node('c').label).toBe('Node');
  });

  it('shows pulses through dimming', () => {
    const style = setup({ focusId: 'a', pulses: new Map([['c', 1]]) }).node('c');
    expect(style.label).toBe('Node');
    expect(style.size as number).toBeGreaterThan(10);
  });
});

describe('colour helpers', () => {
  it('mixes linearly', () => {
    expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('pulses for three seconds', () => {
    expect(pulseStrength(0)).toBe(1);
    expect(pulseStrength(PULSE_MS)).toBe(0);
    expect(pulseStrength(-1)).toBe(0);
  });
});
