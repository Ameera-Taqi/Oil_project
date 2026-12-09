import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/domain/twin';
import { localToWorld, worldToLocal, type AnnotationTransform } from '../src/services/annotationTransforms';

const point = { x: 2, y: -3, z: 0.6 };
const trs = {
  position: { x: 11, y: -20, z: 7 }, scale: { x: 2, y: -3, z: 0.25 },
  quaternion: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 },
};
const matrix = [0, 2, 0, 0, 3, 0, 0, 0, 0, 0, 0.25, 0, 11, -20, 7, 1];
const shear = [1, 0.5, 0, 0, 1, 2, -0.5, 0, 0, 0.75, 1, 0, -3, 2, 1, 1];
const near = (actual: Vec3, expected: Vec3) => {
  for (const axis of ['x', 'y', 'z'] as const) expect(Math.abs(actual[axis] - expected[axis])).toBeLessThan(1e-10);
};

describe('component-local annotation positions', () => {
  it('agrees on absolute world position for TRS and a Three-compatible column-major matrix', () => {
    for (const transform of [trs, matrix]) {
      near(localToWorld(point, transform), { x: 2, y: -16, z: 7.15 });
      near(worldToLocal({ x: 2, y: -16, z: 7.15 }, transform), point);
    }
  });
  it.each<[string, AnnotationTransform]>([['TRS', trs], ['matrix', matrix], ['parent shear', shear]])(
    'round-trips 500 times without measurable drift: %s', (_, transform) => {
      let p = { ...point };
      for (let i = 0; i < 500; i++) p = worldToLocal(localToWorld(p, transform), transform);
      near(p, point);
    });
  it('retains the anchor when a component moves between exploded and assembled positions', () => {
    const anchor = worldToLocal({ x: 2, y: -16, z: 7.15 }, trs);
    const moved = { ...trs, position: { x: -9, y: -10, z: 5 } };
    near(localToWorld(anchor, moved), { x: -18, y: -6, z: 5.15 });
    near(localToWorld(anchor, trs), { x: 2, y: -16, z: 7.15 });
  });
  it('rejects singular, projective and malformed transforms', () => {
    expect(() => worldToLocal(point, { ...trs, scale: { ...trs.scale, z: 0 } })).toThrow(/singular/);
    expect(() => localToWorld(point, matrix.with(3, -1))).toThrow(/affine/);
    expect(() => worldToLocal(point, [1, 2, 3])).toThrow(/matrix/);
  });
});
