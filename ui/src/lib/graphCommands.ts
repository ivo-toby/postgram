export const ENTITY_TYPES = ['document', 'memory', 'person', 'project', 'task', 'interaction'];

export type GraphCommand =
  | { kind: 'empty' }
  | { kind: 'hubs' }
  | { kind: 'path'; from: string; to: string }
  | { kind: 'filter'; types: string[] }
  | { kind: 'toggle-3d' }
  /** `hint` explains a command that is started but not complete yet. */
  | { kind: 'search'; query: string; hint: string | null };

const PATH_HINT = 'path <A> <B>: quote names with spaces, or write path A -> B';
const FILTER_HINT = `filter:<type>, one of all, ${ENTITY_TYPES.join(', ')}`;

function parsePathEnds(args: string): [string, string] | null {
  const arrow = args.split(/\s*(?:->|→)\s*/);
  const ends = arrow.length > 1
    ? arrow
    : [...args.matchAll(/"([^"]*)"|(\S+)/g)].map(match => match[1] ?? match[2] ?? '');
  const [from, to, ...rest] = ends.map(end => end.trim().replace(/^"(.*)"$/, '$1').trim());
  if (!from || !to || rest.length > 0) return null;
  return [from, to];
}

export function parseGraphCommand(input: string): GraphCommand {
  const text = input.trim();
  if (!text) return { kind: 'empty' };
  if (/^hubs$/i.test(text)) return { kind: 'hubs' };
  if (/^(toggle\s+)?3d$/i.test(text)) return { kind: 'toggle-3d' };

  const filter = /^filter:\s*(.*)$/i.exec(text);
  if (filter) {
    const names = filter[1]!.toLowerCase().split(/[\s,]+/).filter(Boolean);
    if (names.length === 1 && names[0] === 'all') return { kind: 'filter', types: [...ENTITY_TYPES] };
    if (names.length > 0 && names.every(name => ENTITY_TYPES.includes(name))) {
      return { kind: 'filter', types: names };
    }
    return { kind: 'search', query: text, hint: FILTER_HINT };
  }

  const path = /^path(?:\s+(.*))?$/i.exec(text);
  if (path) {
    const ends = parsePathEnds(path[1] ?? '');
    if (ends) return { kind: 'path', from: ends[0], to: ends[1] };
    return { kind: 'search', query: text, hint: PATH_HINT };
  }

  return { kind: 'search', query: text, hint: null };
}
