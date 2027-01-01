import { describe, expect, it } from 'vitest';
import { createSseParser, type SseMessage } from './sse.ts';

function collect(chunks: string[]): SseMessage[] {
  const out: SseMessage[] = [];
  const parser = createSseParser(message => out.push(message));
  for (const chunk of chunks) parser.push(chunk);
  return out;
}

describe('createSseParser', () => {
  it('parses named events with ids', () => {
    expect(collect(['event: activity\ndata: {"a":1}\nid: 7\n\n'])).toEqual([
      { event: 'activity', data: '{"a":1}', id: '7' },
    ]);
  });

  it('reassembles events split at arbitrary chunk boundaries', () => {
    const raw = 'event: activity\r\ndata: one\r\n\r\nevent: activity\r\ndata: two\r\n\r\n';
    expect(collect([...raw]).map(m => m.data)).toEqual(['one', 'two']);
  });

  it('ignores heartbeat comments and events without data', () => {
    expect(collect([': ping\n\n', 'event: activity\n\n', 'data: x\n\n'])).toEqual([
      { event: 'message', data: 'x', id: null },
    ]);
  });

  it('joins multiple data lines and keeps an unfinished event pending', () => {
    expect(collect(['data: a\ndata: b\n\ndata: partial\n'])).toEqual([
      { event: 'message', data: 'a\nb', id: null },
    ]);
  });
});
