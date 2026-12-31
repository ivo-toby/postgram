-- Add optional tag-based scoping to API keys ("call-safe packs" / restricted agent views).
-- NULL or empty array means unrestricted; non-empty array restricts access to entities
-- whose tags overlap allowed_tags (`tags && allowed_tags`).
ALTER TABLE api_keys
  ADD COLUMN IF NOT EXISTS allowed_tags text[];
