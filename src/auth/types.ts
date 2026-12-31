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
  allowedTags?: string[] | null | undefined;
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
  allowedTags?: string[] | null | undefined;
};
