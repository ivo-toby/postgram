-- 019_image_entities.sql
-- Image memories: 'image' becomes an entity type and image vectors get their
-- own table, because chunks.embedding is fixed at vector(1536).

ALTER TABLE entities DROP CONSTRAINT entities_type_check;
ALTER TABLE entities ADD CONSTRAINT entities_type_check
  CHECK (type IN ('memory','person','project','task','interaction','document','image'));

CREATE TABLE image_embeddings (
  entity_id uuid PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE,
  embedding vector(3072) NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  dimensions integer NOT NULL,
  embedded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_entities_image_sha256
  ON entities ((metadata #>> '{image,sha256}'))
  WHERE type = 'image';
