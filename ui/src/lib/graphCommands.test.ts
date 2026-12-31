import { describe, expect, it } from 'vitest';
import { ENTITY_TYPES, parseGraphCommand } from './graphCommands.ts';

describe('parseGraphCommand', () => {
  it('recognises the fixed commands in any case', () => {
    expect(parseGraphCommand('  ')).toEqual({ kind: 'empty' });
    expect(parseGraphCommand('Hubs')).toEqual({ kind: 'hubs' });
    expect(parseGraphCommand('toggle 3D')).toEqual({ kind: 'toggle-3d' });
    expect(parseGraphCommand('3d')).toEqual({ kind: 'toggle-3d' });
  });

  it.each([
    ['path Ada Postgram', 'Ada', 'Postgram'],
    ['path "Ada Lovelace" Postgram', 'Ada Lovelace', 'Postgram'],
    ['path Ada Lovelace -> Brain HUD', 'Ada Lovelace', 'Brain HUD'],
    ['path "Ada Lovelace" → "Brain HUD"', 'Ada Lovelace', 'Brain HUD'],
  ])('parses %s', (input, from, to) => {
    expect(parseGraphCommand(input)).toEqual({ kind: 'path', from, to });
  });

  it('falls back to search with a hint when path ends are ambiguous', () => {
    for (const input of ['path', 'path Ada', 'path planning for robots']) {
      expect(parseGraphCommand(input)).toMatchObject({ kind: 'search', query: input, hint: expect.stringContaining('path <A> <B>') as unknown });
    }
  });

  it('parses type filters and rejects unknown types', () => {
    expect(parseGraphCommand('filter:person')).toEqual({ kind: 'filter', types: ['person'] });
    expect(parseGraphCommand('filter:person,project')).toEqual({ kind: 'filter', types: ['person', 'project'] });
    expect(parseGraphCommand('filter:all')).toEqual({ kind: 'filter', types: ENTITY_TYPES });
    expect(parseGraphCommand('filter:banana')).toMatchObject({ kind: 'search', hint: expect.stringContaining('filter:<type>') as unknown });
  });

  it('treats everything else as a search', () => {
    expect(parseGraphCommand('hubs of europe')).toEqual({ kind: 'search', query: 'hubs of europe', hint: null });
  });
});
