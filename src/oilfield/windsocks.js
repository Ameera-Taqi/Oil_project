import * as THREE from 'three';
import { cylinder, tube } from './geometry.js';
import { WIND } from '../environment/wind.js';

const MAST = 6.2;
const LENGTH = 2.4;

/** Open truncated cone along +X with five orange/white bands (vertex colours), mouth at the mast. */
function sockGeometry() {
  const g = new THREE.CylinderGeometry(0.32, 0.16, LENGTH, 14, 10, true);
  g.rotateZ(Math.PI / 2); // axis along X, wide mouth at the mast (x = 0)
  g.translate(LENGTH / 2, 0, 0);
  const p = g.attributes.position;
  const col = [];
  for (let i = 0; i < p.count; i++) {
    const band = Math.min(4, Math.floor((p.getX(i) / LENGTH) * 5 + 1e-3));
    const c = band % 2 === 0 ? [0.93, 0.33, 0.06] : [0.95, 0.94, 0.9];
    col.push(...c);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/**
 * H2S windsocks: galvanised mast (batched) and a fabric sock that turns into the
 * wind, droops in lulls and flutters (vertex shader). One draw call for all socks.
 */
export function buildWindsocks(spots, { batcher, kit, heightAt }) {
  const galv = kit.materials.get('M_Galvanized');
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WIND.uniforms.uTime;
    shader.uniforms.uWind = WIND.uniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float k = clamp( position.x / ${LENGTH.toFixed(2)}, 0.0, 1.0 );
        float limp = 1.0 - smoothstep( 0.15, 0.8, uWind.z );
        transformed.y -= k * k * limp * 1.6;
        transformed.x -= k * k * limp * 0.9;
        float flap = sin( uTime * 9.0 - position.x * 3.2 ) * 0.045 + sin( uTime * 5.3 - position.x * 2.1 ) * 0.03;
        transformed.z += flap * k * ( 0.4 + uWind.z );
        transformed.y += flap * 0.5 * k;`);
  };
  material.customProgramCacheKey = () => 'windsock';

  const geo = sockGeometry();
  const mesh = new THREE.InstancedMesh(geo, material, spots.length);
  mesh.name = 'Windsocks';
  mesh.castShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const tops = spots.map(([x, z]) => {
    const y = heightAt(x, z);
    batcher.addGeometry(cylinder(x, y - 0.3, z, 0.045, MAST + 0.3, 8, { tile: 1 }), galv, { layer: 'detail' });
    const ring = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      ring.push(new THREE.Vector3(x + 0.08, y + MAST - 0.05 + Math.cos(a) * 0.33, z + Math.sin(a) * 0.33));
    }
    batcher.addGeometry(tube(ring, 0.012, { radial: 4 }), galv, { layer: 'detail' });
    return new THREE.Vector3(x, y + MAST - 0.05, z);
  });

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  let yaw = Math.atan2(-WIND.direction.y, WIND.direction.x);
  function update(dt) {
    const target = Math.atan2(-WIND.direction.y, WIND.direction.x);
    yaw += (target - yaw) * (1 - Math.exp(-0.8 * dt));
    tops.forEach((p, i) => {
      q.setFromAxisAngle(up, yaw + Math.sin(WIND.uniforms.uTime.value * 0.7 + i) * 0.08);
      mesh.setMatrixAt(i, m.compose(p, q, one));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0);
  mesh.computeBoundingSphere();
  mesh.boundingSphere.radius += 4;
  return { mesh, update };
}
