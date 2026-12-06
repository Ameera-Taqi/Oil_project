import * as THREE from 'three';
import { loadGLTF } from '../assets/loader.js';

/** Blender (x, y, z) -> Three.js (x, z, -y). */
const fromBlender = ([x, y, z]) => new THREE.Vector3(x, z, -y);

/**
 * Load the Blender oilfield kit and split it into reusable pieces:
 *   props      Map<name, { parts: [{ geometry, material, matrix }], anchors: { name: Vector3 } }>
 *              (matrices are relative to the prop origin; Blender spaced props along X for baking)
 *   materials  Map<name, Material> — one shared instance per material name
 *   pumpjack   { nodes: Object3D[], clip } animated unit at the origin
 */
export async function loadKit(renderer, onProgress) {
  const { gltf, entry } = await loadGLTF('oilfield_kit', renderer, onProgress);
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const materials = new Map();
  const textures = new Set();

  const shared = (mat) => {
    if (!materials.has(mat.name)) {
      mat.vertexColors = true;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
        if (!mat[key]) continue;
        mat[key].anisotropy = aniso;
        textures.add(mat[key]);
      }
      Object.assign(mat, entry.materialTweaks?.[mat.name] ?? {});
      materials.set(mat.name, mat);
    }
    return materials.get(mat.name);
  };

  gltf.scene.updateMatrixWorld(true);
  const props = new Map();
  const pumpjackNodes = [];
  let triangles = 0;
  for (const node of [...gltf.scene.children]) {
    if (node.name.startsWith('PJ_')) {
      node.traverse((o) => {
        if (o.isMesh) o.material = shared(o.material);
      });
      pumpjackNodes.push(node);
      continue;
    }
    if (!node.name.startsWith('Kit_')) continue;
    const inv = node.matrixWorld.clone().invert();
    const parts = [];
    node.traverse((o) => {
      if (!o.isMesh) return;
      parts.push({ geometry: o.geometry, material: shared(o.material), matrix: inv.clone().multiply(o.matrixWorld) });
      triangles += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
    });
    const raw = node.userData.anchors ? JSON.parse(node.userData.anchors) : {};
    const anchors = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, fromBlender(v)]));
    props.set(node.userData.kit_prop ?? node.name.slice(4), { parts, anchors });
  }

  return {
    props,
    materials,
    pumpjack: { nodes: pumpjackNodes, clip: gltf.animations[0] },
    stats: { props: props.size, materials: materials.size, textures: textures.size, triangles },
  };
}
