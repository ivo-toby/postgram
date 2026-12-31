import { describe, it, expect } from 'vitest';
import { getNodeColor, getNodeSize, getNodeOpacity, ENTITY_COLORS } from './nodeStyles.ts';

describe('getNodeColor', () => {
  it('returns type-specific color for known types', () => {
    expect(getNodeColor('document')).toBe(ENTITY_COLORS['document']);
    expect(getNodeColor('memory')).toBe(ENTITY_COLORS['memory']);
    expect(getNodeColor('person')).toBe(ENTITY_COLORS['person']);
  });

  it('returns fallback color for unknown type', () => {
    expect(getNodeColor('unknown_type')).toBe(ENTITY_COLORS['default']);
  });
});

describe('getNodeSize', () => {
  it('grows with degree for every type', () => {
    for (const type of ['document', 'memory', 'person', 'project', 'task', 'interaction']) {
      expect(getNodeSize(type, 20)).toBeGreaterThan(getNodeSize(type, 2));
    }
  });

  it('grows logarithmically: each doubling adds the same amount', () => {
    const step = getNodeSize('memory', 7) - getNodeSize('memory', 3);
    expect(getNodeSize('memory', 15) - getNodeSize('memory', 7)).toBeCloseTo(step);
  });

  it('caps the size for very high degrees', () => {
    expect(getNodeSize('document', 1_000_000)).toBe(18);
  });
});

describe('getNodeOpacity', () => {
  it('returns 0.6 for pending enrichment', () => {
    expect(getNodeOpacity('pending')).toBe(0.6);
  });

  it('returns 1.0 for completed enrichment', () => {
    expect(getNodeOpacity('completed')).toBe(1.0);
  });

  it('returns 1.0 for null enrichment status', () => {
    expect(getNodeOpacity(null)).toBe(1.0);
  });
});
