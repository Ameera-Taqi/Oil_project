/**
 * Walk blocking against equipment footprints. Blockers are either circles
 * { x, z, r } or oriented boxes { cx, cz, c, s, x0, z0, x1, z1 } (local bounds,
 * yaw given as cos/sin). Returns the push-out offset for a point, or null.
 */
const CELL = 24;

export function createWalkBlockers(blockers, margin = 0.25) {
  const grid = new Map();
  const add = (b, minX, maxX, minZ, maxZ) => {
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz++) {
        const k = gx * 100003 + gz;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(b);
      }
    }
  };
  for (const b of blockers) {
    if (b.r !== undefined) {
      add(b, b.x - b.r, b.x + b.r, b.z - b.r, b.z + b.r);
    } else {
      const ext = Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.z0), Math.abs(b.z1)) * 1.42;
      add(b, b.cx - ext, b.cx + ext, b.cz - ext, b.cz + ext);
    }
  }

  const out = { x: 0, z: 0 };
  return {
    count: blockers.length,
    /** Offset that moves (x, z) just outside any blocker it is inside, or null if clear. */
    resolve(x, z) {
      const list = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
      if (!list) return null;
      let px = x;
      let pz = z;
      let hit = false;
      for (const b of list) {
        if (b.r !== undefined) {
          const dx = px - b.x;
          const dz = pz - b.z;
          const d = Math.hypot(dx, dz);
          const r = b.r + margin;
          if (d >= r) continue;
          const k = d > 1e-4 ? r / d : 0;
          px = b.x + (d > 1e-4 ? dx * k : r);
          pz = b.z + (d > 1e-4 ? dz * k : 0);
          hit = true;
        } else {
          const dx = px - b.cx;
          const dz = pz - b.cz;
          const lx = dx * b.c - dz * b.s;
          const lz = dx * b.s + dz * b.c;
          const x0 = b.x0 - margin;
          const x1 = b.x1 + margin;
          const z0 = b.z0 - margin;
          const z1 = b.z1 + margin;
          if (lx <= x0 || lx >= x1 || lz <= z0 || lz >= z1) continue;
          const pushes = [x0 - lx, x1 - lx, z0 - lz, z1 - lz];
          let i = 0;
          for (let k = 1; k < 4; k++) if (Math.abs(pushes[k]) < Math.abs(pushes[i])) i = k;
          const nlx = i < 2 ? lx + pushes[i] : lx;
          const nlz = i >= 2 ? lz + pushes[i] : lz;
          px = b.cx + nlx * b.c + nlz * b.s;
          pz = b.cz - nlx * b.s + nlz * b.c;
          hit = true;
        }
      }
      if (!hit) return null;
      out.x = px - x;
      out.z = pz - z;
      return out;
    },
  };
}
