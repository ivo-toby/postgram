# Proposal: I want Postgram to be able to process images

Status: draft

## Problem

Postgram today only stores and searches text memories. Images cannot be
uploaded, are never embedded, and never show up in search results. There is
no way to find an image by meaning, neither with a text query ("the red bike
on the bridge") nor with another image.

## Outcome

Postgram can process images end to end:

- Every uploaded image is normalized to a common format before it is embedded: it is decoded, resized to a configurable input size whose default is settled by research into the default CLIP model the design picks for the image-embedding provider, and converted to a standard pixel layout, so every accepted input format produces the same embedding input.

- Every upload is validated before anything is stored or embedded: the file
  size must stay within a configured maximum, the declared MIME type must be
  one of the supported image formats, and the leading bytes must match that
  format (magic bytes), so a mislabeled file is rejected before storage.

- An image file (bytes/base64) can be uploaded through a new MCP tool and a
  new REST endpoint.
- The uploaded image is embedded with a multimodal model (CLIP), so text
  queries can also find images.
- The image embedding runs through a separate, configurable image-embedding
  provider, independent of the existing text embedding provider (openai /
  ollama / openai-compatible).
- An uploaded image becomes a first-class `image` entity, so the existing
  owner, visibility, tags and search filters apply to it like to any other
  entity.
- The image embedding is stored separately from the text chunk embeddings,
  keyed by entity id: text chunks live in a fixed `vector(1536)` column and
  the image model's dimension will differ.
- A sha256 content hash of the bytes goes into the entity metadata, so
  re-uploading the same image can be detected and backup/restore can skip
  unchanged files.
- Upload is asynchronous like text storage: the endpoint validates
  synchronously, stores the bytes plus a `pending` image entity, and the
  enrichment worker embeds it and marks it `completed`. Image entities skip
  text chunking and LLM extraction.
- Search results include uploaded images in two ways: mixed into the general
  `search` results (MCP tool and REST), and through a dedicated image-only
  search, exposed as a new image-search MCP tool and a new REST endpoint,
  mirroring the existing search.
- Image search results carry entity metadata by default; the original bytes
  are included as a base64 string only when the caller passes an
  `includeBytes` flag (default false), and a dedicated REST endpoint returns
  the original bytes of one image entity with the same visibility checks.
- Image search accepts both kinds of query: a text query and an uploaded
  image (image-to-image similarity).
- All new configuration (storage mount, maximum upload size, image-embedding
  provider, model and input size) is added to docker-compose.yml,
  .env.example, the Dockerfile defaults and the README tables in the same
  change.

## Out of scope

- Changes to the existing text embedding pipeline and its providers.
- Changes to existing entity types and their behaviour.
- Image generation, editing, captioning or OCR: Postgram embeds the image,
  it does not describe or transform it.
- Video and other non-image media.
- CLI support for image upload.

## Decision made in the writer's scope

- Should Postgram keep the original image bytes on upload, and where?
  - Chosen: yes. The original bytes are stored as files on a configurable
    mount point (a docker volume or bind mount for now), accessed through a
    storage interface so another backend (for example S3) can be plugged in
    later without changing call sites. PostgreSQL keeps only a reference next
    to the new `image` entity: the storage key/path plus content type, size
    and sha256 content hash. The CLIP embedding itself is stored outside the
    fixed-dimension text chunk column (see the outcome), so the design only
    picks the exact table.
  - Why: without the original bytes an image entity could never be served
    back, re-embedded after a model change, or used as a stored source of
    truth; a mount point adds no new storage service or dependency today
    (the bytes live outside PostgreSQL, whose backup interaction is the open
    question below), the storage interface keeps S3 (or anything else) a
    configuration change away, and deleting an image entity deletes its file
    through the same interface.
- How is the image-embedding provider configured, and which model embeds the
  image in the first iteration?
  - Chosen: the image-embedding provider is a configurable slot with several
    connectable backends (for example a local CLIP runtime and a remote
    multimodal API), selected by configuration the same way the existing
    text embedding providers are, so more than one provider can be
    connected. For the first iteration the image is embedded by Google's
    hosted multimodal embedding service (Google's model served through
    Google's API), not by a locally run model.

- What are the accepted image formats and the maximum upload size?
  - Chosen: JPEG, PNG and HEIC are accepted; the maximum upload size is
    4 MB for now and is configurable, so the upload validation reads it
    from configuration. Normalization (decode, resize to the input size,
    standard pixel layout) uses sharp, the single new runtime dependency;
    HEIC decoding works if sharp's prebuilt libvips includes libheif on the
    alpine Docker image, which the design verifies with a decode test and
    otherwise falls back to JPEG/PNG only on that platform.

## Open questions

- Which CLIP model/variant and backend ship as the default for each
  image-embedding provider beyond the first-iteration choice settled above.
  - Probable answer (operator): gemini-embedding-2 served from Google Cloud,
    to be confirmed in the design.
- How image results appear in search responses (metadata only, or bytes /
  a URL to the stored image).
  - Answer (operator): the search response includes the image bytes as a
    base64-encoded string next to the entity metadata, opt-in through an
    `includeBytes` flag that defaults to false; a dedicated REST endpoint
    serves the original bytes of a single image entity.
- Whether the new upload endpoint needs its own API-key scope or reuses the
  existing write scope.
  - Answer (operator): it reuses the existing write scope; no new API-key
    scope is added for image upload.
- How the stored image bytes interact with the existing backup/restore
  path.
  - Answer (operator): uploaded images are included in the full backup and
    are restored into the storage solution configured on the Postgram
    instance when a backup is restored.
