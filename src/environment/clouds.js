import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { WIND } from './wind.js';

/** Tileable fBm (periodic value-noise lattice) baked once into a small texture. */
function cloudTexture(size = 256) {
  const rnd = mulberry32(5);
  const octaves = [[8, 0.5], [16, 0.27], [32, 0.15], [64, 0.08]];
  const lattices = octaves.map(([n]) => Float32Array.from({ length: n * n }, rnd));
  const data = new Uint8Array(size * size * 4);
  const fade = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const vals = [0, 0];
      for (let layer = 0; layer < 2; layer++) {
        let v = 0;
        octaves.forEach(([n, amp], o) => {
          const L = lattices[o];
          const fx = ((x + layer * 61) / size) * n;
          const fy = ((y + layer * 37) / size) * n;
          const ix = Math.floor(fx);
          const iy = Math.floor(fy);
          const tx = fade(fx - ix);
          const ty = fade(fy - iy);
          const at = (i, j) => L[((j % n) + n) % n * n + (((i % n) + n) % n)];
          const a = at(ix, iy);
          const b = at(ix + 1, iy);
          const c = at(ix, iy + 1);
          const d = at(ix + 1, iy + 1);
          v += (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty) * amp;
        });
        vals[layer] = v / 1.0;
      }
      const i = (y * size + x) * 4;
      data[i] = Math.min(255, vals[0] * 255);
      data[i + 1] = Math.min(255, vals[1] * 255);
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * Sparse fair-weather cloud layer on a camera-centred dome, drifting with the
 * wind. Two texture layers at different scales/speeds; one sun-offset sample for
 * cheap self-shading. Replaces the static clouds of the baked sky cubemap.
 */
export function createClouds(sunDirection, { coverage = 0.56, brightness = 2.0 } = {}) {
  const uniforms = {
    map: { value: cloudTexture() },
    uOffset: { value: new THREE.Vector4() },
    uSun: { value: sunDirection.clone().normalize() },
    uCoverage: { value: coverage },
    uBrightness: { value: brightness },
  };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( position, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec4 uOffset; uniform vec3 uSun; uniform float uCoverage; uniform float uBrightness;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize( vDir );
          if ( d.y <= 0.0 ) discard;
          vec2 p = d.xz / ( d.y + 0.1 );
          vec2 uv1 = p * 0.16 + uOffset.xy;
          vec2 uv2 = p * 0.43 + uOffset.zw;
          float c = texture2D( map, uv1 ).r * 0.7 + texture2D( map, uv2 ).g * 0.3;
          float cov = smoothstep( uCoverage, uCoverage + 0.2, c );
          if ( cov < 0.003 ) discard;
          float toward = texture2D( map, uv1 + uSun.xz * 0.012 ).r * 0.7 + texture2D( map, uv2 ).g * 0.3;
          float lit = clamp( 1.0 - ( toward - c ) * 5.0, 0.55, 1.15 );
          float horizon = smoothstep( 0.015, 0.22, d.y );
          float silver = pow( max( dot( d, uSun ), 0.0 ), 8.0 ) * ( 1.0 - cov ) * 1.6;
          vec3 col = mix( vec3( 0.62, 0.62, 0.64 ), vec3( 1.0, 0.95, 0.88 ), lit ) * uBrightness;
          col += silver * vec3( 1.0, 0.82, 0.6 ) * uBrightness;
          // distant clouds pick up the dusty horizon haze
          col = mix( col, vec3( 0.95, 0.86, 0.74 ) * uBrightness, 1.0 - smoothstep( 0.03, 0.35, d.y ) );
          gl_FragColor = vec4( col, cov * horizon * 0.88 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  mesh.name = 'CloudDome';
  mesh.scale.setScalar(1900);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;

  const drift = new THREE.Vector2();
  return {
    mesh,
    update(dt, cameraWorld) {
      mesh.position.copy(cameraWorld);
      // ~4 m/s at cloud level: a full texture tile drifts past in a few minutes
      drift.addScaledVector(WIND.direction, dt * 0.0011 * (0.6 + WIND.strength));
      uniforms.uOffset.value.set(drift.x, drift.y, drift.x * 1.6 + 0.3, drift.y * 1.6 + 0.7);
    },
  };
}
