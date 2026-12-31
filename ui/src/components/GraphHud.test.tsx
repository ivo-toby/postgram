import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Edge, GraphHub, GraphPath } from '../lib/types.ts';
import PathBreadcrumb from './PathBreadcrumb.tsx';
import TopHubs from './TopHubs.tsx';

describe('TopHubs', () => {
  const hub = { id: 'h1', type: 'project', content: '# Brain HUD', metadata: {}, degree: 12, in_degree: 5, out_degree: 7 } as unknown as GraphHub;

  it('lists title and degree, and reports the clicked hub', async () => {
    const onSelect = vi.fn();
    render(<TopHubs hubs={[hub]} error={null} selectedId="h1" onSelect={onSelect} />);
    const button = screen.getByRole('button', { name: /Brain HUD\s*12/ });
    expect(button).toHaveAttribute('aria-current', 'true');
    await userEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith(hub);
  });

  it('explains an empty graph', () => {
    render(<TopHubs hubs={[]} error={null} selectedId={null} onSelect={vi.fn()} />);
    expect(screen.getByText('No connected entities yet.')).toBeInTheDocument();
  });
});

describe('PathBreadcrumb', () => {
  const path: GraphPath = {
    found: true,
    distance: 2,
    node_ids: ['a', 'b', 'c'],
    entities: ['a', 'b', 'c'].map(id => ({ id, type: 'person', content: `Node ${id}`, metadata: {} })),
    edges: [
      { id: '1', source_id: 'a', target_id: 'b', relation: 'involves' } as Edge,
      { id: '2', source_id: 'c', target_id: 'b', relation: 'part_of' } as Edge,
    ],
  };

  it('shows each hop in its stored direction with clickable steps', async () => {
    const onSelect = vi.fn();
    render(<PathBreadcrumb trace={{ status: 'found', path }} selectedId="a" onSelect={onSelect} onClear={vi.fn()} />);
    expect(screen.getByText('Shortest path · 2 hops')).toBeInTheDocument();
    expect(screen.getByText('—[involves]→')).toBeInTheDocument();
    expect(screen.getByText('←[part_of]—')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Node c' }));
    expect(onSelect).toHaveBeenCalledWith('c');
  });

  it('says when there is no path', () => {
    render(<PathBreadcrumb trace={{ status: 'none' }} selectedId={null} onSelect={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByText('These two are not connected within 6 hops.')).toBeInTheDocument();
  });
});
