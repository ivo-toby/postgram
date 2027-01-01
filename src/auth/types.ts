import type { EntityType, Visibility } from '../types/entities.js';

export type Scope = 'read' | 'write' | 'delete' | 'sync';

export type ApiKeyRecord = {
  id: string;
  name: string;
  clientId: string;
  keyHash: string;
  keyPrefix: string;
  scopes: Scope[];
  allowedTypes: EntityType[] | null;
  allowedVisibility: Visibility[];
  /** null means no tag limit; a list limits the key to entities with one of them. */
  allowedTags: string[] | null;
  isActive: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

export type AuthContext = {
  apiKeyId: string | null;
  keyName: string;
  clientId: string | null;
  scopes: Scope[];
  allowedTypes: EntityType[] | null;
  allowedVisibility: Visibility[];
  /** null means no tag limit; a list limits the key to entities with one of them. */
  allowedTags: string[] | null;
};
