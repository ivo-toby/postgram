import type { ActivityEntry, Entity, Edge, SearchResponse, QueueStatus, GraphData, GraphHub, GraphPath, ListResponse, EntityEmbedding, TaskStatus } from './types.ts';
import { createSseParser } from './sse.ts';
import type { WhereResponse, WhereView } from './where.ts';

type ApiClientOptions = {
  apiKey: string;
  onUnauthorized: () => void;
};

type RequestOptions = {
  method?: string;
  body?: unknown;
};

export type BulkArchiveEntitiesResponse = {
  archived: Array<{ id: string }>;
  failed: Array<{ id: string; code: string; message: string }>;
};

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => ({})) as { error?: { message?: string } };
  return new ApiError(body.error?.message ?? `Request failed: ${response.status}`, response.status);
}

async function request<T>(
  apiKey: string,
  onUnauthorized: () => void,
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 401) {
    onUnauthorized();
    throw new Error('Unauthorized');
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected content-type: ${contentType}`);
  }
  return response.json() as Promise<T>;
}

export function createApiClient(options: ApiClientOptions) {
  const r = <T>(path: string, req?: RequestOptions) =>
    request<T>(options.apiKey, options.onUnauthorized, path, req);

  return {
    listEntities(params: {
      type?: string;
      status?: string;
      visibility?: string;
      owner?: string;
      memory_role?: 'durable_memory' | 'session_context';
      tags?: string[];
      limit?: number;
      offset?: number;
      include_archived?: boolean;
    }) {
      const qs = new URLSearchParams();
      if (params.type) qs.set('type', params.type);
      if (params.status) qs.set('status', params.status);
      if (params.visibility) qs.set('visibility', params.visibility);
      if (params.owner) qs.set('owner', params.owner);
      if (params.memory_role) qs.set('memory_role', params.memory_role);
      if (params.tags?.length) qs.set('tags', params.tags.join(','));
      qs.set('limit', String(params.limit ?? 100));
      qs.set('offset', String(params.offset ?? 0));
      if (params.include_archived) qs.set('include_archived', 'true');
      return r<ListResponse<Entity>>(`/api/entities?${qs}`);
    },

    getEntity(id: string) {
      return r<{ entity: Entity }>(`/api/entities/${id}`);
    },

    createEntity(input: {
      type: string;
      content?: string;
      visibility?: string;
      owner?: string;
      status?: string;
      tags?: string[];
      source?: string;
      metadata?: Record<string, unknown>;
    }) {
      return r<{ entity: Entity }>('/api/entities', { method: 'POST', body: input });
    },

    updateEntity(id: string, input: {
      version: number;
      content?: string | null;
      visibility?: string;
      status?: string | null;
      tags?: string[];
      source?: string | null;
      metadata?: Record<string, unknown>;
    }) {
      return r<{ entity: Entity }>(`/api/entities/${id}`, { method: 'PATCH', body: input });
    },

    deleteEntity(id: string) {
      return r<{ id: string; deleted: true }>(`/api/entities/${id}`, { method: 'DELETE' });
    },

    bulkArchiveEntities(ids: string[]) {
      return r<BulkArchiveEntitiesResponse>('/api/entities/bulk/archive', {
        method: 'POST',
        body: { ids },
      });
    },

    listTasks(params: {
      status?: TaskStatus;
      context?: string;
      limit?: number;
      offset?: number;
      include_archived?: boolean;
    } = {}) {
      // Features are tasks too; the task viewer only shows plain tasks.
      const qs = new URLSearchParams({ kind: 'task' });
      if (params.status) qs.set('status', params.status);
      if (params.context) qs.set('context', params.context);
      qs.set('limit', String(params.limit ?? 50));
      qs.set('offset', String(params.offset ?? 0));
      if (params.include_archived) qs.set('include_archived', 'true');
      return r<ListResponse<Entity>>(`/api/tasks?${qs}`);
    },

    updateTask(id: string, input: {
      version: number;
      content?: string;
      status?: TaskStatus | null;
      context?: string;
      due_date?: string;
      tags?: string[];
      visibility?: string;
      metadata?: Record<string, unknown>;
    }) {
      return r<{ entity: Entity }>(`/api/tasks/${id}`, { method: 'PATCH', body: input });
    },

    completeTask(id: string, version: number) {
      return r<{ entity: Entity }>(`/api/tasks/${id}/complete`, {
        method: 'POST',
        body: { version },
      });
    },

    searchEntities(input: {
      query: string;
      type?: string;
      tags?: string[];
      visibility?: string;
      owner?: string;
      memory_role?: 'durable_memory' | 'session_context';
      limit?: number;
      threshold?: number;
      recency_weight?: number;
      expand_graph?: boolean;
      include_archived?: boolean;
    }) {
      return r<SearchResponse>('/api/search', { method: 'POST', body: input });
    },

    expandGraph(entityId: string, params: { depth?: number; relation_types?: string[]; owner?: string } = {}) {
      const qs = new URLSearchParams();
      if (params.depth !== undefined) qs.set('depth', String(params.depth));
      if (params.relation_types?.length) qs.set('relation_types', params.relation_types.join(','));
      if (params.owner) qs.set('owner', params.owner);
      const query = qs.toString();
      return r<GraphData>(`/api/entities/${entityId}/graph${query ? `?${query}` : ''}`);
    },

    getGraphHubs(params: { limit?: number; type?: string; visibility?: string; owner?: string } = {}) {
      const qs = new URLSearchParams();
      if (params.limit !== undefined) qs.set('limit', String(params.limit));
      if (params.type) qs.set('type', params.type);
      if (params.visibility) qs.set('visibility', params.visibility);
      if (params.owner) qs.set('owner', params.owner);
      const query = qs.toString();
      return r<{ hubs: GraphHub[] }>(`/api/graph/hubs${query ? `?${query}` : ''}`);
    },

    getGraphPath(from: string, to: string, params: { max_depth?: number; relation_types?: string[]; owner?: string } = {}) {
      const qs = new URLSearchParams({ from, to });
      if (params.max_depth !== undefined) qs.set('max_depth', String(params.max_depth));
      if (params.relation_types?.length) qs.set('relation_types', params.relation_types.join(','));
      if (params.owner) qs.set('owner', params.owner);
      return r<GraphPath>(`/api/graph/path?${qs}`);
    },

    listActivity(params: { limit?: number; since?: string; operation?: string } = {}) {
      const qs = new URLSearchParams();
      if (params.limit !== undefined) qs.set('limit', String(params.limit));
      if (params.since) qs.set('since', params.since);
      if (params.operation) qs.set('operation', params.operation);
      const query = qs.toString();
      return r<{ entries: ActivityEntry[] }>(`/api/activity${query ? `?${query}` : ''}`);
    },

    /**
     * Reads the live activity stream until the server closes it or `signal`
     * aborts. Uses `fetch` because `EventSource` cannot send the auth header.
     */
    async streamActivity(handlers: {
      signal: AbortSignal;
      onOpen?: () => void;
      onEntry: (entry: ActivityEntry) => void;
    }): Promise<void> {
      const response = await fetch('/api/activity/stream', {
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          Accept: 'text/event-stream',
        },
        signal: handlers.signal,
      });
      if (response.status === 401) {
        options.onUnauthorized();
        throw new ApiError('Unauthorized', 401);
      }
      if (!response.ok) throw await toApiError(response);
      const contentType = response.headers.get('content-type') ?? '';
      if (!response.body || !contentType.includes('text/event-stream')) {
        throw new Error(`Unexpected content-type: ${contentType}`);
      }

      handlers.onOpen?.();
      const parser = createSseParser(message => {
        if (message.event !== 'activity') return;
        let entry: ActivityEntry;
        try {
          entry = JSON.parse(message.data) as ActivityEntry;
        } catch {
          return; // one malformed event must not end the stream
        }
        handlers.onEntry(entry);
      });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        parser.push(decoder.decode(value, { stream: true }));
      }
    },

    listEdges(entityId: string, params: { relation?: string; direction?: string } = {}) {
      const qs = new URLSearchParams();
      if (params.relation) qs.set('relation', params.relation);
      if (params.direction) qs.set('direction', params.direction);
      const query = qs.toString();
      return r<{ edges: Edge[] }>(`/api/entities/${entityId}/edges${query ? `?${query}` : ''}`);
    },

    createEdge(input: {
      source_id: string;
      target_id: string;
      relation: string;
      confidence?: number;
      metadata?: Record<string, unknown>;
    }) {
      return r<{ edge: Edge }>('/api/edges', { method: 'POST', body: input });
    },

    deleteEdge(id: string) {
      return r<{ id: string; deleted: true }>(`/api/edges/${id}`, { method: 'DELETE' });
    },

    getQueueStatus() {
      return r<QueueStatus>('/api/queue');
    },

    getEmbeddings(ids: string[]) {
      return r<{ embeddings: EntityEmbedding[] }>('/api/entities/embeddings', {
        method: 'POST',
        body: { ids },
      });
    },

    getHealth() {
      return r<{ status: string }>('/health');
    },

    getWhere(params: { view: WhereView; include_released?: boolean; include_done?: boolean }) {
      const qs = new URLSearchParams();
      qs.set('view', params.view);
      if (params.include_released === true) qs.set('include_released', 'true');
      if (params.include_done === true) qs.set('include_done', 'true');
      return r<WhereResponse>(`/api/where?${qs}`);
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
