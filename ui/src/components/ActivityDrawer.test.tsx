import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityFeed } from '../hooks/useActivityStream.ts';
import type { ActivityEntry } from '../lib/types.ts';
import ActivityDrawer from './ActivityDrawer.tsx';

const entry: ActivityEntry = {
  id: '1', operation: 'edge.create', entity_id: 'aaaaaaaa-1', entity_type: 'person', client_name: 'claude-code',
  details: { targetId: 'bbbbbbbb-2', relation: 'involves' }, timestamp: new Date().toISOString(),
};
const feed = (entries: ActivityEntry[]): ActivityFeed => ({ entries, status: 'live', subscribe: () => () => {} });

describe('ActivityDrawer', () => {
  beforeEach(() => { localStorage.clear(); });

  it('shows a receipt with client, operation and links to both ends', async () => {
    const onOpenEntity = vi.fn();
    render(<ActivityDrawer feed={feed([entry])} getLabel={id => id === 'aaaaaaaa-1' ? 'Ada' : null} onOpenEntity={onOpenEntity} />);
    expect(screen.getByText('edge.create')).toBeInTheDocument();
    expect(screen.getByText('claude-code')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ada' }));
    await userEvent.click(screen.getByRole('button', { name: 'entity bbbbbbbb' }));
    expect(onOpenEntity.mock.calls).toEqual([['aaaaaaaa-1'], ['bbbbbbbb-2']]);
  });

  it('handles rows without a client or entity', () => {
    render(<ActivityDrawer feed={feed([{ ...entry, operation: 'key.list', entity_id: null, client_name: null, details: {} }])} getLabel={() => null} onOpenEntity={vi.fn()} />);
    expect(screen.getByText('system')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('names a workspace without linking to it', () => {
    render(<ActivityDrawer feed={feed([{ ...entry, operation: 'workspace_create', entity_type: null, details: {} }])} getLabel={() => null} onOpenEntity={vi.fn()} />);
    expect(screen.getByText('workspace aaaaaaaa')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('remembers that it was collapsed', async () => {
    const props = { feed: feed([entry]), getLabel: () => null, onOpenEntity: vi.fn() };
    const { unmount } = render(<ActivityDrawer {...props} />);
    await userEvent.click(screen.getByRole('button', { name: /Activity/ }));
    expect(screen.queryByText('edge.create')).not.toBeInTheDocument();
    unmount();
    render(<ActivityDrawer {...props} />);
    expect(screen.queryByText('edge.create')).not.toBeInTheDocument();
  });
});
