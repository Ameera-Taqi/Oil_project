import * as THREE from 'three';

/**
 * All pumpjacks share one animated template. Each frame the template is posed
 * once per unit (its own speed and phase) and the resulting part matrices are
 * written into InstancedMeshes: one draw call per template primitive for the
 * whole field instead of one per primitive per unit.
 *
 * Every unit is assigned one of three classes each frame:
 *   near  full detail, casts shadows (inside the shadow frustum)
 *   mid   full detail, no shadow pass
 *   far   decimated LOD (PJL_* nodes from the Blender kit), no shadow pass
 * Each class only draws the units currently in it.
 */
const NEAR = 0;
const MID = 1;
const FAR = 2;

const isLod = (o, root) => {
  for (let p = o; p && p !== root.parent; p = p.parent) if (p.name.startsWith('PJL_')) return true;
  return false;
};

export function createPumpjackField(kit, units, { lodDistance = 90 } = {}) {
  const root = new THREE.Group();
  root.name = 'PumpjackTemplate';
  for (const node of kit.pumpjack.nodes) root.add(node);
  root.updateMatrixWorld(true);

  const clip = kit.pumpjack.clip;
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  const duration = clip.duration;

  const group = new THREE.Group();
  group.name = 'Pumpjacks';
  const parts = [];
  let hasLod = false;
  const instanced = (o, name, cast) => {
    const mesh = new THREE.InstancedMesh(o.geometry, o.material, units.length);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };
  for (const node of kit.pumpjack.nodes) {
    node.traverse((o) => {
      if (!o.isMesh) return;
      const local = new THREE.Matrix4();
      for (let p = o; p !== node; p = p.parent) local.premultiply(p.matrix);
      if (isLod(o, node)) {
        hasLod = true;
        parts.push({ node, local, sets: [null, null, instanced(o, `PJ:${o.name}:far`, false)] });
      } else {
        parts.push({ node, local, sets: [instanced(o, `PJ:${o.name}:near`, true), instanced(o, `PJ:${o.name}:mid`, false), null] });
      }
    });
  }
  // without an LOD in the kit, far units fall back to full detail
  if (!hasLod) {
    for (const p of parts) p.sets[FAR] = p.sets[MID];
  }

  const placements = units.map((u) => u.matrix);
  const origins = units.map((u) => new THREE.Vector3().setFromMatrixPosition(u.matrix));
  const m = new THREE.Matrix4();
  const phases = new Float32Array(units.length);
  const cls = new Uint8Array(units.length);
  const counts = [0, 0, 0];
  const slots = new Uint16Array(units.length);
  let membership = '';

  function refreshBounds() {
    for (const p of parts) {
      for (const mesh of new Set(p.sets)) {
        if (!mesh) continue;
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.computeBoundingSphere();
        mesh.boundingSphere.radius += 4; // animated parts swing beyond the rest pose
      }
    }
  }

  function pose(t) {
    counts[NEAR] = counts[MID] = counts[FAR] = 0;
    for (let i = 0; i < units.length; i++) {
      const c = !hasLod && cls[i] === FAR ? MID : cls[i];
      slots[i] = counts[c]++;
    }
    for (const p of parts) {
      for (let c = 0; c < 3; c++) {
        if (p.sets[c] && !(c === FAR && !hasLod)) p.sets[c].count = counts[c];
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const cycle = (t * u.speed / duration + u.phase) % 1;
      phases[i] = cycle;
      action.time = cycle * duration;
      mixer.update(0);
      const c = !hasLod && cls[i] === FAR ? MID : cls[i];
      for (const p of parts) {
        const mesh = p.sets[c];
        if (!mesh) continue;
        p.node.updateMatrix();
        m.multiplyMatrices(placements[i], p.node.matrix).multiply(p.local);
        mesh.setMatrixAt(slots[i], m);
      }
    }
    for (const p of parts) {
      for (const mesh of p.sets) if (mesh) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  cls.fill(NEAR);
  pose(0);
  refreshBounds();

  const triangles = { lod0: 0, lod1: 0 };
  for (const p of parts) {
    const g = (p.sets[NEAR] ?? p.sets[FAR]).geometry;
    triangles[p.sets[NEAR] ? 'lod0' : 'lod1'] += (g.index?.count ?? g.attributes.position.count) / 3;
  }

  return {
    group,
    /** Cycle position 0..1 per unit (0 = start of the clip), for audio cues. */
    phases,
    setLodDistance(d) {
      lodDistance = d;
    },
    /**
     * Pose all units at time t. Units within `radius` of the shadow `centre` cast
     * shadows; units farther than the LOD distance from `viewer` use the LOD mesh.
     */
    update(t, centre, radius, viewer) {
      for (let i = 0; i < units.length; i++) {
        if (centre && origins[i].distanceTo(centre) < radius) cls[i] = NEAR;
        else if (viewer && origins[i].distanceTo(viewer) > lodDistance) cls[i] = FAR;
        else cls[i] = MID;
      }
      pose(t);
      const key = cls.join();
      if (key !== membership) {
        membership = key;
        refreshBounds();
      }
    },
    get classes() {
      return { near: counts[NEAR], mid: counts[MID], far: counts[FAR] };
    },
    stats: {
      units: units.length,
      drawCalls: parts.length,
      hasLod,
      trianglesPerUnit: Math.round(triangles.lod0),
      trianglesPerUnitLod: Math.round(triangles.lod1),
    },
  };
}
