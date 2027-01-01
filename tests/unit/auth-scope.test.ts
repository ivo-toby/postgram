import { describe, expect, it } from 'vitest';

import {
  checkTagAccess,
  checkTypeAccess,
  checkVisibilityAccess,
  normalizeAllowedTags,
  requireScope
} from '../../src/auth/key-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import { AppError, ErrorCode } from '../../src/util/errors.js';

function makeAuthContext(
  overrides: Partial<AuthContext> = {}
): AuthContext {
  return {
    apiKeyId: 'key-1',
    keyName: 'test-key',
    clientId: 'test-key',
    scopes: ['read', 'write'],
    allowedTypes: null,
    allowedVisibility: ['shared', 'work'],
    allowedTags: null,
    ...overrides
  };
}

function expectAppError(
  callback: () => void,
  code: ErrorCode
): void {
  try {
    callback();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    return;
  }

  throw new Error('expected AppError to be thrown');
}

describe('requireScope', () => {
  it('allows a granted scope', () => {
    expect(() => requireScope(makeAuthContext(), 'read')).not.toThrow();
  });

  it('throws FORBIDDEN when the scope is missing', () => {
    expectAppError(
      () => requireScope(makeAuthContext({ scopes: ['read'] }), 'delete'),
      ErrorCode.FORBIDDEN
    );
  });
});

describe('checkTypeAccess', () => {
  it('allows all types when the key has no type restriction', () => {
    expect(() =>
      checkTypeAccess(makeAuthContext({ allowedTypes: null }), 'memory')
    ).not.toThrow();
  });

  it('throws FORBIDDEN when the entity type is not allowed', () => {
    expectAppError(
      () =>
        checkTypeAccess(
          makeAuthContext({ allowedTypes: ['task', 'project'] }),
          'memory'
        ),
      ErrorCode.FORBIDDEN
    );
  });
});

describe('checkVisibilityAccess', () => {
  it('allows matching visibility values', () => {
    expect(() =>
      checkVisibilityAccess(makeAuthContext(), 'shared')
    ).not.toThrow();
  });

  it('throws FORBIDDEN when the visibility is not allowed', () => {
    expectAppError(
      () =>
        checkVisibilityAccess(
          makeAuthContext({ allowedVisibility: ['shared'] }),
          'personal'
        ),
      ErrorCode.FORBIDDEN
    );
  });
});

describe('checkTagAccess', () => {
  it('allows any tags when allowedTags is null', () => {
    expect(() =>
      checkTagAccess(makeAuthContext({ allowedTags: null }), [])
    ).not.toThrow();
  });

  it('allows nothing when allowedTags is empty', () => {
    expectAppError(
      () => checkTagAccess(makeAuthContext({ allowedTags: [] }), ['private']),
      ErrorCode.FORBIDDEN
    );
  });

  it('allows entities carrying at least one allowed tag', () => {
    expect(() =>
      checkTagAccess(
        makeAuthContext({ allowedTags: ['public-profile', 'call-safe'] }),
        ['work', 'call-safe']
      )
    ).not.toThrow();
  });

  it('throws FORBIDDEN when entity tags do not overlap allowedTags', () => {
    expectAppError(
      () =>
        checkTagAccess(
          makeAuthContext({ allowedTags: ['call-safe'] }),
          ['private', 'finance']
        ),
      ErrorCode.FORBIDDEN
    );
  });

  it('normalizes whitespace and duplicates in allowedTags', () => {
    expect(normalizeAllowedTags([' a ', 'b', 'a', '  '])).toEqual(['a', 'b']);
    expect(normalizeAllowedTags(['  '])).toEqual([]);
    expect(normalizeAllowedTags(null)).toBeNull();
  });
});
