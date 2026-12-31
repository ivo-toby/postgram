import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../lib/api.ts';
import type { GraphHub } from '../lib/types.ts';
import CommandBar from './CommandBar.tsx';

const hub = (id: string, degree: number) =>
  ({ id, type: 'project', content: id, metadata: {}, degree, in_degree: degree, out_degree: 0 }) as unknown as GraphHub;

function setup() {
  const searchEntities = vi.fn(async ({ query }: { query: string }) => ({
    results: [{ entity: { id: `hit-${query}`, type: 'memory', content: `Result for ${query}`, metadata: {} } }],
  }));
  const props = {
    api: { searchEntities } as unknown as ApiClient,
    hubs: [hub('Alpha', 9), hub('Beta', 4)],
    onOpenEntity: vi.fn(),
    onFilter: vi.fn(),
    onToggle3d: vi.fn(),
    onTracePath: vi.fn(async (): Promise<string | null> => null),
  };
  render(<><textarea aria-label="note" /><CommandBar {...props} /></>);
  return { ...props, searchEntities, input: screen.getByRole('combobox'), user: userEvent.setup() };
}

describe('CommandBar', () => {
  it('focuses on / and ⌘K, but leaves / alone while typing elsewhere', () => {
    const { input } = setup();
    const note = screen.getByLabelText('note');
    note.focus();
    fireEvent.keyDown(note, { key: '/' });
    expect(input).not.toHaveFocus();
    fireEvent.keyDown(note, { key: 'k', metaKey: true });
    expect(input).toHaveFocus();
    input.blur();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(input).toHaveFocus();
  });

  it('opens the best match even when Enter comes before the results', async () => {
    const { user, input, onOpenEntity, searchEntities } = setup();
    await user.type(input, 'robots{Enter}');
    await waitFor(() => expect(onOpenEntity).toHaveBeenCalledWith('hit-robots'));
    expect(searchEntities).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('');
  });

  it('picks a hub with the arrow keys', async () => {
    const { user, input, onOpenEntity, searchEntities } = setup();
    await user.type(input, 'hubs{ArrowDown}{Enter}');
    expect(onOpenEntity).toHaveBeenCalledWith('Beta');
    expect(searchEntities).not.toHaveBeenCalled();
  });

  it('filters by type and completes partial type names', async () => {
    const { user, input, onFilter } = setup();
    await user.type(input, 'filter:person{Enter}');
    expect(onFilter).toHaveBeenLastCalledWith(['person']);
    await user.type(input, 'filter:proj{Enter}');
    expect(onFilter).toHaveBeenLastCalledWith(['project']);
  });

  it('switches to 3D', async () => {
    const { user, input, onToggle3d } = setup();
    await user.type(input, 'toggle 3d{Enter}');
    expect(onToggle3d).toHaveBeenCalledTimes(1);
  });

  it('traces a path and keeps the input when an end is unknown', async () => {
    const { user, input, onTracePath } = setup();
    onTracePath.mockResolvedValueOnce('Nothing found for "Zed"');
    await user.type(input, 'path Ada Zed{Enter}');
    expect(onTracePath).toHaveBeenCalledWith('Ada', 'Zed');
    expect(await screen.findByText('Nothing found for "Zed"')).toBeInTheDocument();
    expect(input).toHaveValue('path Ada Zed');
  });
});
