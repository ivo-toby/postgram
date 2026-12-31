import { describe, expect, it } from 'vitest';
import { layoutGraph3d, type Point3 } from './layout3d.ts';

const distance = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('layoutGraph3d', () => {
  const ids = ['hub', 'a', 'b', 'c', 'far', 'far2'];
  const links: Array<[string, string]> = [['hub', 'a'], ['hub', 'b'], ['c', 'hub'], ['far', 'far2']];

  it('places every node in 3D with connected nodes closest', () => {
    const { positions } = layoutGraph3d({ ids, links, previous: {} });
    expect(Object.keys(positions).sort()).toEqual([...ids].sort());
    expect(Object.values(positions).flat().every(Number.isFinite)).toBe(true);
    expect(Object.values(positions).some(p => Math.abs(p[2]) > 0.1)).toBe(true);
    expect(distance(positions['hub']!, positions['a']!)).toBeLessThan(distance(positions['a']!, positions['far']!));
  });

  it('keeps known nodes near their place when one is added', () => {
    const first = layoutGraph3d({ ids, links, previous: {} }).positions;
    const next = layoutGraph3d({ ids: [...ids, 'new'], links: [...links, ['new', 'a']], previous: first }).positions;
    expect(distance(first['hub']!, next['hub']!)).toBeLessThan(2);
    expect(distance(next['new']!, next['a']!)).toBeLessThan(distance(next['new']!, next['far']!));
  });

  it('ignores self-links and links to nodes that are not shown', () => {
    const { positions } = layoutGraph3d({ ids: ['a'], links: [['a', 'a'], ['a', 'gone']], previous: {} });
    expect(Object.keys(positions)).toEqual(['a']);
  });
});
