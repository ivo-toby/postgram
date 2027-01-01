import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ApiClient } from '../lib/api.ts';
import type { GraphHub, SearchResult } from '../lib/types.ts';
import { ENTITY_TYPES, parseGraphCommand } from '../lib/graphCommands.ts';
import { entityTitle } from '../lib/entityTitle.ts';
import { getNodeColor } from '../lib/nodeStyles.ts';

type Props = {
  api: ApiClient;
  hubs: GraphHub[];
  onOpenEntity: (id: string) => void;
  onFilter: (types: string[]) => void;
  onToggle3d: () => void;
  /** Resolves with an error message, or null when the path is on its way. */
  onTracePath: (from: string, to: string) => Promise<string | null>;
};

type Item = {
  key: string;
  label: string;
  detail: string;
  color?: string;
  run: () => void;
};

const SEARCH_DELAY_MS = 250;
const SEARCH_LIMIT = 8;

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

export default function CommandBar({ api, hubs, onOpenEntity, onFilter, onToggle3d, onTracePath }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ query: string; results: SearchResult[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const enterPendingRef = useRef(false);

  const command = useMemo(() => parseGraphCommand(text), [text]);
  const query = command.kind === 'search' ? command.query : null;
  const results = found && found.query === query ? found.results : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const palette = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      const slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target);
      if (!palette && !slash) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (query === null) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api.searchEntities({ query, limit: SEARCH_LIMIT })
        .then(res => { if (!cancelled) setFound({ query, results: res.results }); })
        .catch((error: unknown) => {
          if (cancelled) return;
          setFound({ query, results: [] });
          setMessage(error instanceof Error ? error.message : 'Search failed');
        });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, query]);

  function change(next: string) {
    setText(next);
    setActive(0);
    setMessage(null);
    setOpen(true);
    enterPendingRef.current = false;
  }

  function finish() {
    change('');
    setOpen(false);
    inputRef.current?.blur();
  }

  const complete = (next: string) => () => {
    change(next);
    inputRef.current?.focus();
  };
  const openEntity = (id: string) => () => {
    onOpenEntity(id);
    finish();
  };
  const hubItems = (list: GraphHub[]): Item[] => list.map(hub => ({
    key: hub.id,
    label: entityTitle(hub, 70),
    detail: `${hub.degree} links`,
    color: getNodeColor(hub.type),
    run: openEntity(hub.id),
  }));

  let items: Item[] = [];
  let hint: string | null = null;
  switch (command.kind) {
    case 'empty':
      items = [
        { key: 'hubs', label: 'hubs', detail: 'Best-connected entities', run: complete('hubs') },
        { key: 'path', label: 'path <A> <B>', detail: 'Shortest path between two entities', run: complete('path ') },
        { key: 'filter', label: 'filter:<type>', detail: 'Show only these types', run: complete('filter:') },
        { key: '3d', label: 'toggle 3d', detail: 'Open the 3D knowledge graph', run: () => { finish(); onToggle3d(); } },
      ];
      break;
    case 'hubs':
      items = hubItems(hubs);
      if (items.length === 0) hint = 'No hubs loaded yet';
      break;
    case 'toggle-3d':
      items = [{ key: '3d', label: 'toggle 3d', detail: 'Open the 3D knowledge graph', run: () => { finish(); onToggle3d(); } }];
      break;
    case 'filter':
      items = [{
        key: 'filter',
        label: command.types.length === ENTITY_TYPES.length ? 'Show all types' : `Show only ${command.types.join(', ')}`,
        detail: 'filter',
        run: () => { onFilter(command.types); finish(); },
      }];
      break;
    case 'path': {
      const { from, to } = command;
      items = [{
        key: 'path',
        label: `${from} → ${to}`,
        detail: 'Trace shortest path',
        run: () => {
          setMessage('Looking up both ends…');
          void onTracePath(from, to).then(error => {
            if (error) setMessage(error);
            else finish();
          });
        },
      }];
      break;
    }
    case 'search':
      hint = command.hint;
      if (/^filter:/i.test(command.query)) {
        const typed = command.query.slice('filter:'.length).trim().toLowerCase();
        items = ['all', ...ENTITY_TYPES].filter(type => type.startsWith(typed)).map(type => ({
          key: type,
          label: `filter:${type}`,
          detail: type === 'all' ? 'Show every type' : 'Show only this type',
          ...(type === 'all' ? {} : { color: getNodeColor(type) }),
          run: () => { onFilter(type === 'all' ? ENTITY_TYPES : [type]); finish(); },
        }));
      } else {
        items = (results ?? []).map(({ entity }) => ({
          key: entity.id,
          label: entityTitle(entity, 70),
          detail: entity.type,
          color: getNodeColor(entity.type),
          run: openEntity(entity.id),
        }));
        if (!hint && !message) {
          if (!results) hint = 'Searching…';
          else if (items.length === 0) hint = 'No matches';
        }
      }
      break;
  }
  const activeIndex = Math.min(active, items.length - 1);

  // Enter pressed before the results were in: act on them once they arrive.
  useEffect(() => {
    if (!enterPendingRef.current || !results) return;
    enterPendingRef.current = false;
    items[0]?.run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (items.length > 0) {
        setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
      }
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const item = items[activeIndex];
      if (item) item.run();
      else if (query !== null && !results) enterPendingRef.current = true;
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      finish();
    }
  }

  const status = message ?? hint;
  const showList = open && (items.length > 0 || status !== null);

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(32rem,calc(100%-8rem))]">
      {showList && (
        <div
          className="mb-2 max-h-72 overflow-y-auto rounded-xl border border-gray-700 bg-gray-900 py-1 shadow-xl"
          onMouseDown={e => e.preventDefault()}
        >
          {status && <p role="status" className="px-3 py-1.5 text-xs text-gray-400">{status}</p>}
          <ul id={listId} role="listbox" aria-label="Suggestions">
            {items.map((item, index) => (
              <li
                key={item.key}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                ref={index === activeIndex ? el => el?.scrollIntoView?.({ block: 'nearest' }) : undefined}
                onClick={item.run}
                onMouseMove={() => { if (index !== activeIndex) setActive(index); }}
                className={`flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer ${
                  index === activeIndex ? 'bg-gray-800 text-white' : 'text-gray-300'
                }`}
              >
                {item.color && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />}
                <span className="truncate flex-1">{item.label}</span>
                <span className="shrink-0 text-xs text-gray-500">{item.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-2 rounded-full border border-gray-700 bg-gray-900 px-4 shadow-xl focus-within:border-blue-500">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search or run a command"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && items.length > 0 ? `${listId}-${activeIndex}` : undefined}
          value={text}
          placeholder="Search or type a command"
          onChange={e => change(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className="flex-1 min-w-0 bg-transparent py-2.5 text-sm text-white placeholder-gray-500 outline-none"
        />
        <kbd className="hidden sm:block shrink-0 rounded border border-gray-700 px-1.5 text-[11px] text-gray-500">⌘K</kbd>
      </div>
    </div>
  );
}
