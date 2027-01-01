// The one place that decides which entities an API key may touch: type,
// visibility and tags. Use `entityAccessSql` in queries and the other helpers
// on loaded rows, so a new limit only has to be added here.
import type { EntityType, Visibility } from '../types/entities.js';
import { AppError, ErrorCode } from '../util/errors.js';
import {
  checkTagAccess,
  checkTypeAccess,
  checkVisibilityAccess
} from './key-service.js';
import type { AuthContext } from './types.js';

export type AccessFields = {
  type: EntityType;
  visibility: Visibility;
  tags: readonly string[];
};

const ALL_VISIBILITIES: readonly Visibility[] = ['personal', 'work', 'shared'];

/** True when the key has no type, visibility or tag limit at all. */
export function isUnrestricted(auth: AuthContext): boolean {
  return (
    auth.allowedTypes === null &&
    auth.allowedTags === null &&
    ALL_VISIBILITIES.every((visibility) =>
      auth.allowedVisibility.includes(visibility)
    )
  );
}

/** Throws FORBIDDEN when the entity is outside the key's limits. */
export function checkEntityAccess(
  auth: AuthContext,
  entity: AccessFields
): void {
  checkTypeAccess(auth, entity.type);
  checkVisibilityAccess(auth, entity.visibility);
  checkTagAccess(auth, entity.tags);
}

export function canAccessEntity(
  auth: AuthContext,
  entity: AccessFields
): boolean {
  try {
    checkEntityAccess(auth, entity);
    return true;
  } catch {
    return false;
  }
}

/**
 * For data without tags (synced files, machines, repositories): a key that is
 * limited to tags can never prove it may see it, so it is refused.
 */
export function refuseTagRestrictedKey(auth: AuthContext, what: string): void {
  if (auth.allowedTags !== null) {
    throw new AppError(
      ErrorCode.FORBIDDEN,
      `Key '${auth.keyName}' is restricted to tags and cannot use ${what}`
    );
  }
}

/** Query parameters for `entityAccessSql`, in placeholder order. */
export function entityAccessParams(
  auth: AuthContext
): [EntityType[] | null, Visibility[], string[] | null] {
  return [auth.allowedTypes, auth.allowedVisibility, auth.allowedTags];
}

/**
 * SQL condition for the same rule. `alias` is the entities alias, or '' for
 * none. The placeholders are bound to the values of `entityAccessParams`.
 */
export function entityAccessSql(
  alias: string,
  [types, visibility, tags]: readonly [string, string, string]
): string {
  const column = (name: string) => (alias ? `${alias}.${name}` : name);
  return `(
    (${types}::text[] IS NULL OR ${column('type')} = ANY(${types}::text[]))
    AND ${column('visibility')} = ANY(${visibility}::text[])
    AND (${tags}::text[] IS NULL OR ${column('tags')} && ${tags}::text[])
  )`;
}
