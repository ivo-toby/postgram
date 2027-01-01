-- Add optional tag-based scoping to API keys ("call-safe packs" / restricted agent views).
-- NULL means unrestricted; an array restricts access to entities whose tags overlap
-- allowed_tags (`tags && allowed_tags`), so an empty array matches nothing.
ALTER TABLE api_keys
  ADD COLUMN IF NOT EXISTS allowed_tags text[];
