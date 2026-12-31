import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createApiClient } from './api.ts';
import type { Entity } from './types.ts';

function taskEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: 'task-1',
    type: 'task',
    content: 'Task content',
    visibility: 'personal',
    owner: null,
    status: 'inbox',
    enrichment_status: null,
    version: 1,
    tags: [],
    source: null,
    metadata: {},
    created_at: '2026-06-08T08:00:00.000Z',
    updated_at: '2026-06-08T08:00:00.000Z',
    ...overrides,
  };
}

describe('createApiClient', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('injects Authorization header', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [], total: 0, limit: 100, offset: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'test-key', onUnauthorized: vi.fn() });
    await client.listEntities({});

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/entities?limit=100&offset=0',
      expect.objectContaining({
        headers: { Authorization: 'Bearer test-key' },
      })
    );
  });

  it('passes memory role when listing entities', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [], total: 0, limit: 100, offset: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'test-key', onUnauthorized: vi.fn() });
    await client.listEntities({ type: 'memory', memory_role: 'session_context' });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/entities?type=memory&memory_role=session_context&limit=100&offset=0',
      expect.any(Object)
    );
  });

  it('passes memory role when searching entities', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'test-key', onUnauthorized: vi.fn() });
    await client.searchEntities({
      query: 'active context',
      type: 'memory',
      memory_role: 'session_context',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/search',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          query: 'active context',
          type: 'memory',
          memory_role: 'session_context',
        }),
      })
    );
  });

  it('calls onUnauthorized on 401', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const onUnauthorized = vi.fn();
    const client = createApiClient({ apiKey: 'bad-key', onUnauthorized });
    await expect(client.listEntities({})).rejects.toThrow();
    expect(onUnauthorized).toHaveBeenCalled();
  });

  it('throws on non-401 errors', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Not found' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'key', onUnauthorized: vi.fn() });
    await expect(client.getEntity('some-id')).rejects.toThrow('Not found');
  });

  it('POSTs entity IDs in the body when fetching embeddings', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ embeddings: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'key', onUnauthorized: vi.fn() });
    await client.getEmbeddings(['id-1', 'id-2', 'id-3']);

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/entities/embeddings',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: ['id-1', 'id-2', 'id-3'] }),
      })
    );
  });

  it('POSTs entity IDs when bulk archiving entities', async () => {
    const mockFetch = vi.mocked(fetch);
    const response = {
      archived: [{ id: 'id-1' }],
      failed: [{ id: 'id-2', code: 'FORBIDDEN', message: 'Entity not found or not deletable' }],
    };
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify(response), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'key', onUnauthorized: vi.fn() });
    await expect(client.bulkArchiveEntities(['id-1', 'id-2'])).resolves.toEqual(response);

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/entities/bulk/archive',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: ['id-1', 'id-2'] }),
      })
    );
  });

  it('lists tasks with status, pagination, and context filters', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [], total: 0, limit: 25, offset: 50 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'key', onUnauthorized: vi.fn() });
    await client.listTasks({ status: 'inbox', context: '@home', limit: 25, offset: 50 });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/tasks?kind=task&status=inbox&context=%40home&limit=25&offset=50',
      expect.objectContaining({
        headers: { Authorization: 'Bearer key' },
      })
    );
  });

  it('PATCHes task updates with optimistic locking fields', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ entity: taskEntity({ id: 'task-1', version: 3, status: 'next' }) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'key', onUnauthorized: vi.fn() });
    await client.updateTask('task-1', {
      version: 2,
      status: 'next',
      content: 'Review note',
      context: '@desk',
      due_date: '2026-06-09',
      metadata: { priority: 2, scheduled_for: '2026-06-10' },
      tags: ['review'],
      visibility: 'personal',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/tasks/task-1',
      expect.objectContaining({
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          version: 2,
          status: 'next',
          content: 'Review note',
          context: '@desk',
          due_date: '2026-06-09',
          metadata: { priority: 2, scheduled_for: '2026-06-10' },
          tags: ['review'],
          visibility: 'personal',
        }),
      })
    );
  });

  it('completes tasks through the completion endpoint', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ entity: taskEntity({ id: 'task-1', version: 4, status: 'done' }) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const client = createApiClient({ apiKey: 'key', onUnauthorized: vi.fn() });
    await client.completeTask('task-1', 3);

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/tasks/task-1/complete',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ version: 3 }),
      })
    );
  });
});

describe('createApiClient.getWhere', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ view: 'actions', groups: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))));
  });

  it('asks for the actions view without extra parameters when the toggle is off', async () => {
    const client = createApiClient({ apiKey: 'test-key', onUnauthorized: vi.fn() });
    await client.getWhere({ view: 'actions' });

    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/where?view=actions', expect.anything());
  });

  it('asks for released and done work when the toggle is on', async () => {
    const client = createApiClient({ apiKey: 'test-key', onUnauthorized: vi.fn() });
    await client.getWhere({ view: 'stage', include_released: true, include_done: true });

    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/where?view=stage&include_released=true&include_done=true',
      expect.anything()
    );
  });

  it('never sends include_ended and omits flags that are false', async () => {
    const client = createApiClient({ apiKey: 'test-key', onUnauthorized: vi.fn() });
    await client.getWhere({ view: 'actions', include_released: false, include_done: false });

    const url = vi.mocked(fetch).mock.calls[0]?.[0];
    expect(url).toBe('/api/where?view=actions');
    expect(url).not.toContain('include_ended');
  });

  function jsonResponse(body: unknown) {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('builds hub, path and activity queries', async () => {
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockImplementation(() => Promise.resolve(jsonResponse({})));
    const client = createApiClient({ apiKey: 'k', onUnauthorized: vi.fn() });

    await client.getGraphHubs({ limit: 15, type: 'person' });
    await client.getGraphPath('a', 'b', { max_depth: 4, relation_types: ['involves', 'part_of'] });
    await client.listActivity({ limit: 20, operation: 'store' });

    expect(mockFetch.mock.calls.map(call => call[0])).toEqual([
      '/api/graph/hubs?limit=15&type=person',
      '/api/graph/path?from=a&to=b&max_depth=4&relation_types=involves%2Cpart_of',
      '/api/activity?limit=20&operation=store',
    ]);
  });

  it('streams activity with the auth header and skips other or malformed events', async () => {
    const entry = { id: '1', operation: 'store', entity_id: 'e1', entity_type: 'memory', client_name: 'claude-code', details: {}, timestamp: '2026-12-31T10:00:00.000Z' };
    const raw = `event: connected\ndata: {}\n\n: ping\n\nevent: activity\ndata: {oops\n\nevent: activity\ndata: ${JSON.stringify(entry)}\n\n`;
    const bytes = new TextEncoder().encode(raw);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 90));
        controller.enqueue(bytes.slice(90));
        controller.close();
      },
    });
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValueOnce(
      new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    );
    const client = createApiClient({ apiKey: 'k', onUnauthorized: vi.fn() });
    const onOpen = vi.fn();
    const onEntry = vi.fn();

    await client.streamActivity({ signal: new AbortController().signal, onOpen, onEntry });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/activity/stream',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer k' }) as unknown })
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onEntry.mock.calls).toEqual([[entry]]);
  });

  it('logs out when the activity stream is unauthorized', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    const onUnauthorized = vi.fn();
    const client = createApiClient({ apiKey: 'k', onUnauthorized });

    await expect(
      client.streamActivity({ signal: new AbortController().signal, onEntry: vi.fn() })
    ).rejects.toThrow('Unauthorized');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
