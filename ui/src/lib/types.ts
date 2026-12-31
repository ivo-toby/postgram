export type Entity = {
  id: string;
  type: string;
  content: string | null;
  visibility: string;
  owner: string | null;
  status: string | null;
  enrichment_status: string | null;
  version: number;
  tags: string[];
  source: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type Edge = {
  id: string;
  source_id: string;
  target_id: string;
  relation: string;
  confidence: number;
  source: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type GraphNeighbour = {
  id: string;
  type: string;
  content: string | null;
  metadata: Record<string, unknown>;
};

export type SearchResult = {
  entity: Entity;
  chunk_content: string;
  similarity: number;
  score: number;
  related?: Array<{
    entity: GraphNeighbour;
    relation: string;
    direction: 'incoming' | 'outgoing';
  }>;
};

export type SearchResponse = {
  results: SearchResult[];
};

export type QueueStatus = {
  embedding: {
    pending: number;
    completed: number;
    failed: number;
    retry_eligible: number;
    oldest_pending_secs: number | null;
  };
  extraction: {
    pending: number;
    completed: number;
    failed: number;
  } | null;
};

export type GraphData = {
  entities: GraphNeighbour[];
  edges: Edge[];
};

export type ListResponse<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

export type EntityEmbedding = {
  id: string;
  embedding: number[];
};

export type TaskStatus = 'inbox' | 'next' | 'waiting' | 'scheduled' | 'someday' | 'done' | 'archived';

export type TaskMetadata = {
  context?: string;
  due_date?: string;
  scheduled_for?: string;
  priority?: string | number;
  completed_at?: string;
  [key: string]: unknown;
};

export type GraphHub = {
  id: string;
  type: string;
  content: string | null;
  visibility: string;
  tags: string[];
  metadata: Record<string, unknown>;
  degree: number;
  in_degree: number;
  out_degree: number;
};

export type GraphPath = {
  found: boolean;
  distance: number | null;
  node_ids: string[];
  entities: GraphNeighbour[];
  edges: Edge[];
};

export type ActivityEntry = {
  id: string;
  operation: string;
  entity_id: string | null;
  entity_type: string | null;
  client_name: string | null;
  details: Record<string, unknown>;
  timestamp: string;
};
