import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type GraphCanvas from './components/GraphCanvas.tsx';
import type CommandBar from './components/CommandBar.tsx';
import type EntityActions from './components/EntityActions.tsx';
import type { ApiClient } from './lib/api.ts';
import App from './App.tsx';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

// Sigma needs WebGL; the page logic is tested through the props it passes on.
const seen = vi.hoisted(() => ({}) as {
  canvas: ComponentProps<typeof GraphCanvas>;
  bar: ComponentProps<typeof CommandBar>;
  actions: ComponentProps<typeof EntityActions>;
});
vi.mock('./components/GraphCanvas.tsx', () => ({
  default: (props: typeof seen.canvas) => { seen.canvas = props; return <div>{props.children}</div>; },
}));
vi.mock('./components/CommandBar.tsx', () => ({
  default: (props: typeof seen.bar) => { seen.bar = props; return null; },
}));
vi.mock('./components/EntityActions.tsx', () => ({
  default: (props: typeof seen.actions) => { seen.actions = props; return <p>Actions for {props.entity.id}</p>; },
}));

const entity = (id: string) => ({
  id, type: 'memory', content: `note ${id.slice(-1)}`, visibility: 'shared', owner: null, status: null,
  enrichment_status: null, version: 1, tags: [], source: null, metadata: {}, created_at: '2027-01-01T00:00:00.000Z', updated_at: '2027-01-01T00:00:00.000Z',
});
const api = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
vi.mock('./hooks/useApi.ts', () => ({ useApi: () => api as unknown as ApiClient }));

async function openGraph() {
  render(<App />);
  await waitFor(() => expect(seen.canvas.graphHook.graph.order).toBe(3));
}

describe('graph page', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('pgm_api_key', 'k');
    localStorage.setItem('pgm_current_page', 'graph');
    const answer = (value: unknown) => vi.fn(() => Promise.resolve(value));
    Object.assign(api, {
      listEntities: answer({ items: [A, B, C].map(entity), total: 3 }),
      getGraphHubs: answer({ hubs: [] }),
      getQueueStatus: answer(null),
      getQueue: answer(null),
      getEntity: vi.fn((id: string) => Promise.resolve({ entity: entity(id) })),
      listEdges: answer({ edges: [] }),
      listActivity: answer({ entries: [] }),
      streamActivity: vi.fn(() => new Promise(() => {})),
      searchEntities: answer({ results: [] }),
      getGraphPath: answer({ found: false, distance: null, node_ids: [], entities: [], edges: [] }),
    });
  });

  it('flies to the start of a traced path', async () => {
    await openGraph();
    await act(async () => { await seen.bar.onTracePath(A, B); });
    expect(seen.canvas.focus).toEqual({ id: A });
    expect(api['getGraphPath']).toHaveBeenCalled();
  });

  it('does not pull the view back when a slow path answer arrives after a click', async () => {
    await openGraph();
    let answer = (_: unknown) => {};
    api['getGraphPath']!.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    await act(async () => { await seen.bar.onTracePath(A, B); });
    act(() => seen.canvas.onNodeClick(C));
    await act(async () => { answer({ found: true, distance: 1, node_ids: [A, B], entities: [], edges: [] }); await Promise.resolve(); });
    expect(seen.canvas).toMatchObject({ focus: null, selectedId: C, path: null });
  });

  it('drops a path command when something was clicked while its names were looked up', async () => {
    await openGraph();
    let answer = (_: unknown) => {};
    api['searchEntities']!.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    let command: Promise<unknown> = Promise.resolve();
    act(() => { command = Promise.resolve(seen.bar.onTracePath('somebody', B)); });
    act(() => seen.canvas.onNodeClick(C));
    await act(async () => { answer({ results: [{ entity: entity(A) }] }); await command; });
    expect(seen.canvas).toMatchObject({ focus: null, selectedId: C });
    expect(api['getGraphPath']).not.toHaveBeenCalled();
  });

  it('keeps a deleted node only while archived entities are shown', async () => {
    for (const shown of [true, false]) {
      localStorage.setItem('pgm_show_archived', String(shown));
      const { unmount } = render(<App />);
      await waitFor(() => expect(seen.canvas.graphHook.graph.order).toBe(3));
      act(() => seen.canvas.onNodeClick(A));
      await screen.findByText(`Actions for ${A}`);
      act(() => seen.actions.onDelete());
      expect(seen.canvas.graphHook.graph.hasNode(A)).toBe(shown);
      expect(seen.canvas.selectedId).toBeNull();
      unmount();
    }
  });

  it('asks the server for archived entities only while they are shown', async () => {
    for (const shown of [true, false]) {
      localStorage.setItem('pgm_show_archived', String(shown));
      api['listEntities']!.mockClear();
      const { unmount } = render(<App />);
      await waitFor(() => expect(api['listEntities']).toHaveBeenCalled());
      expect(api['listEntities']!.mock.calls[0]![0]).toMatchObject({ include_archived: shown });
      unmount();
    }
  });
});
