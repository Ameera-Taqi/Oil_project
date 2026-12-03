import * as THREE from 'three';

/**
 * All pumpjacks share one animated template. Each frame the template is posed
 * once per unit (its own speed and phase) and the resulting part matrices are
 * written into InstancedMeshes: one draw call per template primitive for the
 * whole field instead of one per primitive per unit.
 *
 * Units are split into two instance sets every frame: those inside the shadow
 * frustum (cast shadows) and the rest (no shadow pass), so distant units never
 * cost shadow-map triangles.
 */
export function createPumpjackField(kit, units) {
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
  for (const node of kit.pumpjack.nodes) {
    node.traverse((o) => {
      if (!o.isMesh) return;
      const local = new THREE.Matrix4();
      for (let p = o; p !== node; p = p.parent) local.premultiply(p.matrix);
      const sets = [true, false].map((cast) => {
        const mesh = new THREE.InstancedMesh(o.geometry, o.material, units.length);
        mesh.name = `PJ:${o.name}:${cast ? 'near' : 'far'}`;
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(mesh);
        return mesh;
      });
      parts.push({ node, local, near: sets[0], far: sets[1] });
    });
  }

  const placements = units.map((u) => u.matrix);
  const origins = units.map((u) => new THREE.Vector3().setFromMatrixPosition(u.matrix));
  const m = new THREE.Matrix4();
  const phases = new Float32Array(units.length);
  const isNear = units.map(() => true);
  let membership = '';

  function refreshBounds() {
    for (const p of parts) {
      for (const mesh of [p.near, p.far]) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.computeBoundingSphere();
        mesh.boundingSphere.radius += 4; // animated parts swing beyond the rest pose
      }
    }
  }

  function pose(t) {
    let nNear = 0;
    let nFar = 0;
    const slots = units.map((_, i) => (isNear[i] ? nNear++ : nFar++));
    for (const p of parts) {
      p.near.count = nNear;
      p.far.count = nFar;
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const cycle = (t * u.speed / duration + u.phase) % 1;
      phases[i] = cycle;
      action.time = cycle * duration;
      mixer.update(0);
      for (const p of parts) {
        p.node.updateMatrix();
        m.multiplyMatrices(placements[i], p.node.matrix).multiply(p.local);
        (isNear[i] ? p.near : p.far).setMatrixAt(slots[i], m);
      }
    }
    for (const p of parts) {
      p.near.instanceMatrix.needsUpdate = true;
      p.far.instanceMatrix.needsUpdate = true;
    }
  }

  pose(0);
  refreshBounds();

  let triangles = 0;
  for (const p of parts) triangles += (p.near.geometry.index?.count ?? p.near.geometry.attributes.position.count) / 3;

  return {
    group,
    /** Cycle position 0..1 per unit (0 = start of the clip), for audio cues. */
    phases,
    /** Pose all units at time t; units within `radius` of `centre` cast shadows. */
    update(t, centre, radius) {
      if (centre) {
        for (let i = 0; i < units.length; i++) isNear[i] = origins[i].distanceTo(centre) < radius;
      }
      pose(t);
      const key = isNear.join();
      if (key !== membership) {
        membership = key;
        refreshBounds();
      }
    },
    stats: { units: units.length, drawCalls: parts.length, trianglesPerUnit: triangles },
  };
}
