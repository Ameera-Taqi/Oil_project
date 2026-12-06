import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ASSETS } from './registry.js';

let gltfLoader = null;
const cache = new Map();

function getLoader(renderer) {
  if (gltfLoader) return gltfLoader;
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
  gltfLoader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  return gltfLoader;
}

function prepare(root, entry, renderer) {
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const stats = { meshes: 0, triangles: 0, materials: new Set(), textures: new Set() };
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = !!entry.shadows?.cast;
    obj.receiveShadow = !!entry.shadows?.receive;
    stats.meshes++;
    const geo = obj.geometry;
    stats.triangles += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      stats.materials.add(mat.name || mat.uuid);
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
        if (mat[key]) {
          mat[key].anisotropy = aniso;
          stats.textures.add(mat[key].uuid);
        }
      }
      Object.assign(mat, entry.materialTweaks?.[mat.name] ?? {});
    }
  });
  return { meshes: stats.meshes, triangles: stats.triangles, materials: stats.materials.size, textures: stats.textures.size };
}

/** Load (once) and return the raw glTF for a registered asset, plus its registry entry. */
export async function loadGLTF(id, renderer, onProgress) {
  const entry = ASSETS[id];
  if (!entry) throw new Error(`Unknown asset "${id}"`);
  if (!cache.has(id)) cache.set(id, getLoader(renderer).loadAsync(entry.url, onProgress));
  const gltf = await cache.get(id);
  return { gltf, entry };
}

/**
 * Load a registered asset. Returns { object, mixer, actions, clips, stats, entry }.
 * Each call returns an independent clone that shares geometry, materials and textures.
 */
export async function loadAsset(id, renderer) {
  const entry = ASSETS[id];
  if (!entry) throw new Error(`Unknown asset "${id}"`);
  if (!cache.has(id)) cache.set(id, getLoader(renderer).loadAsync(entry.url));
  const gltf = await cache.get(id);

  const object = gltf.scene.clone(true);
  object.name = id;
  object.scale.multiplyScalar(entry.unitScale ?? 1);
  object.userData.asset = { id, source: entry.source, license: entry.license };
  const stats = prepare(object, entry, renderer);

  let mixer = null;
  const actions = [];
  if (entry.animation && gltf.animations.length) {
    mixer = new THREE.AnimationMixer(object);
    const wanted = entry.animation.autoplay === true ? gltf.animations.map((c) => c.name) : [].concat(entry.animation.autoplay);
    for (const clip of gltf.animations) {
      if (!wanted.includes(clip.name)) continue;
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.timeScale = entry.animation.timeScale ?? 1;
      action.play();
      actions.push(action);
    }
  }
  return { object, mixer, actions, clips: gltf.animations, stats, entry };
}
