import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/**
 * Physically-based sky rendered ONCE into a cubemap. The cubemap is used as the
 * background (cheap texture lookup, no per-pixel scattering on Quest) and
 * pre-filtered into an environment map for image-based lighting on metals.
 */
export function createSky(renderer, scene, sunDirection, { resolution = 512, cloudCoverage = 0 } = {}) {
  const sky = new Sky();
  sky.scale.setScalar(1000);
  const u = sky.material.uniforms;
  u.turbidity.value = 6.5; // dusty desert haze
  u.rayleigh.value = 1.4;
  u.mieCoefficient.value = 0.006;
  u.mieDirectionalG.value = 0.86;
  u.cloudCoverage.value = cloudCoverage; // moving clouds are drawn by clouds.js instead
  u.cloudDensity.value = 0.35;
  u.cloudElevation.value = 0.6;
  u.sunPosition.value.copy(sunDirection).multiplyScalar(1000);

  const skyScene = new THREE.Scene();
  skyScene.add(sky);

  const target = new THREE.WebGLCubeRenderTarget(resolution, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cubeCamera = new THREE.CubeCamera(1, 2000, target);
  cubeCamera.update(renderer, skyScene);

  const pmrem = new THREE.PMREMGenerator(renderer);
  u.showSunDisc.value = 0; // avoid a hot spot in the reflections
  const env = pmrem.fromScene(skyScene, 0.02, 1, 2000);
  u.showSunDisc.value = 1;
  pmrem.dispose();

  scene.background = target.texture;
  scene.environment = env.texture;
  scene.environmentIntensity = 0.38;
  sky.geometry.dispose();
  sky.material.dispose();
  return { background: target, environment: env };
}
