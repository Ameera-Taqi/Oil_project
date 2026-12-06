import * as THREE from 'three';

/**
 * Soft contact-shadow decals under equipment. The real-time sun shadow only
 * covers a small area around the viewer (especially in VR), so beyond it
 * equipment would float on the sand. These pre-blurred decals ground every unit
 * at any distance: two instanced draws (rounded-box and round), no lighting cost.
 */

function blobTexture(power) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = Math.abs((i + 0.5) / size * 2 - 1);
      const v = Math.abs((j + 0.5) / size * 2 - 1);
      const d = Math.pow(Math.pow(u, power) + Math.pow(v, power), 1 / power);
      const t = Math.min(1, Math.max(0, (d - 0.45) / 0.55));
      const a = 1 - t * t * (3 - 2 * t);
      const k = (j * size + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 0;
      img.data[k + 3] = Math.round(a * a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/**
 * items: [{ x, z, y, yaw, w, d, round, strength }] — centre, ground height,
 * yaw, full width (local X) / depth (local Z), shape and opacity 0..1.
 */
export function buildContactShadows(items) {
  const group = new THREE.Group();
  group.name = 'ContactShadows';
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const c = new THREE.Color();

  for (const round of [false, true]) {
    const list = items.filter((it) => !!it.round === round);
    if (!list.length) continue;
    const mat = new THREE.MeshBasicMaterial({
      name: round ? 'M_ContactRound' : 'M_ContactBox',
      color: 0xffffff, alphaMap: blobTexture(round ? 2 : 5), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: false,
    });
    // black decal; the per-instance colour's red channel is reused as opacity
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphamap_fragment>',
        '#include <alphamap_fragment>\n#ifdef USE_INSTANCING_COLOR\n diffuseColor.a *= vColor.r;\n diffuseColor.rgb = vec3( 0.0 );\n#endif'
      );
    };
    mat.customProgramCacheKey = () => 'contact-shadow';
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(up, it.yaw ?? 0);
      m.compose(p.set(it.x, it.y + 0.03, it.z), q, s.set(it.w, 1, it.d));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setRGB(it.strength, it.strength, it.strength));
    });
    mesh.name = round ? 'ContactShadowsRound' : 'ContactShadowsBox';
    mesh.renderOrder = 2;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}
