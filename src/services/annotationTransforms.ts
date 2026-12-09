import type { Vec3 } from '../domain/twin';

export type AnnotationTransform = ReadonlyArray<number> | {
  readonly position: Vec3;
  readonly quaternion: Vec3 & { readonly w: number };
  readonly scale: Vec3;
};

/** Column-major affine matrix, matching a component's composed world matrix (including ancestors). */
function matrix(transform: AnnotationTransform): ReadonlyArray<number> {
  if (!('quaternion' in transform)) {
    if (transform.length !== 16 || !transform.every(Number.isFinite)
      || transform[3] !== 0 || transform[7] !== 0 || transform[11] !== 0 || transform[15] !== 1) {
      throw new Error('Expected a finite column-major affine 4×4 matrix.');
    }
    return transform;
  }
  const { position: p, quaternion: q, scale: s } = transform;
  const norm = Math.hypot(q.x, q.y, q.z, q.w);
  if (!Number.isFinite(norm) || norm === 0 || ![p.x, p.y, p.z, s.x, s.y, s.z].every(Number.isFinite)) {
    throw new Error('Invalid component transform.');
  }
  const x = q.x / norm, y = q.y / norm, z = q.z / norm, w = q.w / norm;
  return [
    (1 - 2 * (y*y + z*z)) * s.x, 2 * (x*y + z*w) * s.x, 2 * (x*z - y*w) * s.x, 0,
    2 * (x*y - z*w) * s.y, (1 - 2 * (x*x + z*z)) * s.y, 2 * (y*z + x*w) * s.y, 0,
    2 * (x*z + y*w) * s.z, 2 * (y*z - x*w) * s.z, (1 - 2 * (x*x + y*y)) * s.z, 0,
    p.x, p.y, p.z, 1,
  ];
}

export function localToWorld(point: Vec3, transform: AnnotationTransform): Vec3 {
  const m = matrix(transform), { x, y, z } = point;
  return {
    x: m[0]*x + m[4]*y + m[8]*z + m[12],
    y: m[1]*x + m[5]*y + m[9]*z + m[13],
    z: m[2]*x + m[6]*y + m[10]*z + m[14],
  };
}

export function worldToLocal(point: Vec3, transform: AnnotationTransform): Vec3 {
  const m = matrix(transform);
  const x = point.x - m[12], y = point.y - m[13], z = point.z - m[14];
  // Solve the 3×3 linear part; normalizing its columns makes the singularity test independent of units.
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  const a = m[0]/sx, b = m[4]/sy, c = m[8]/sz;
  const d = m[1]/sx, e = m[5]/sy, f = m[9]/sz;
  const g = m[2]/sx, h = m[6]/sy, i = m[10]/sz;
  const det = a*(e*i - f*h) + b*(f*g - d*i) + c*(d*h - e*g);
  if (!Number.isFinite(det) || Math.abs(det) <= Number.EPSILON) throw new Error('Component transform is singular.');
  return {
    x: ((e*i - f*h)*x + (c*h - b*i)*y + (b*f - c*e)*z) / det / sx,
    y: ((f*g - d*i)*x + (a*i - c*g)*y + (c*d - a*f)*z) / det / sy,
    z: ((d*h - e*g)*x + (b*g - a*h)*y + (a*e - b*d)*z) / det / sz,
  };
}
