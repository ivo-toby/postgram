export type SseMessage = {
  event: string;
  data: string;
  id: string | null;
};

/**
 * Incremental Server-Sent Events parser. `EventSource` cannot send an
 * `Authorization` header, so the UI reads the stream with `fetch` and feeds the
 * decoded text in here, in whatever chunks the network delivers.
 */
export function createSseParser(onMessage: (message: SseMessage) => void) {
  let buffer = '';
  let event = '';
  let data: string[] = [];
  let id: string | null = null;

  function handleLine(line: string) {
    if (line === '') {
      if (data.length > 0) {
        onMessage({ event: event || 'message', data: data.join('\n'), id });
      }
      event = '';
      data = [];
      id = null;
      return;
    }
    if (line.startsWith(':')) return; // comment, used as heartbeat

    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id') id = value;
  }

  return {
    push(chunk: string) {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        handleLine(buffer.slice(0, newline).replace(/\r$/, ''));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    },
  };
}
