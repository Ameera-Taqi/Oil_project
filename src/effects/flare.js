import * as THREE from 'three';
import { WIND } from '../environment/wind.js';

const NOISE = /* glsl */ `
  float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  float vnoise( vec2 p ) {
    vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y );
  }
  float fbm3( vec2 p ) { return vnoise( p ) * 0.55 + vnoise( p * 2.1 + 3.1 ) * 0.3 + vnoise( p * 4.3 - 1.7 ) * 0.15; }
`;

/**
 * Elevated flare: an axial billboard flame (procedural noise, wind-tilted), a soft
 * glow and a handful of recycled smoke puffs. Three draw calls, no particle system.
 * `setSize(0..1)` scales the flame with the month's flared volume.
 */
export function createFlare(tip) {
  const group = new THREE.Group();
  group.name = 'FlareFX';
  const uniforms = {
    uTime: WIND.uniforms.uTime,
    uWind: WIND.uniforms.uWind,
    uTip: { value: tip.clone() },
    uLength: { value: 9 },
    uSize: { value: 0.5 },
  };

  // flame: quad spanning [-1,1] x [0,1], expanded along the (wind-bent) flame axis facing the eye
  const flameGeo = new THREE.PlaneGeometry(2, 1, 1, 8).translate(0, 0.5, 0);
  const flame = new THREE.Mesh(flameGeo, new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uWind; uniform vec3 uTip; uniform float uLength;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float h = position.y;
        // the flame leans downwind, more toward its tip
        vec3 lean = vec3( uWind.x, 0.0, uWind.y ) * ( 0.25 + 0.55 * uWind.z );
        vec3 axisPos = uTip + vec3( 0.0, h * uLength, 0.0 ) + lean * h * h * uLength * 0.8;
        vec3 axisDir = normalize( vec3( 0.0, 1.0, 0.0 ) + lean * 1.6 * h );
        vec3 toEye = normalize( cameraPosition - axisPos );
        vec3 side = normalize( cross( axisDir, toEye ) );
        float width = uLength * 0.24 * ( 0.35 + 0.65 * sin( 3.14159 * clamp( h * 0.92 + 0.08, 0.0, 1.0 ) ) );
        vec3 p = axisPos + side * position.x * width;
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uSize;
      varying vec2 vUv;
      ${NOISE}
      vec3 srgbToLinear( vec3 c ) { return pow( c, vec3( 2.2 ) ); }
      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float y = vUv.y;
        // two scrolling noise layers: slow body billows + fast licking tongues near the top
        float n = fbm3( vec2( x * 2.2, y * 3.0 - uTime * 2.4 ) );
        float n2 = fbm3( vec2( x * 4.5 + 7.0, y * 6.5 - uTime * 4.3 ) );
        float lick = fbm3( vec2( x * 7.0 - 3.0, y * 9.0 - uTime * 6.0 ) );
        float edge = abs( x ) * ( 1.0 + y * 0.7 ) + ( n - 0.5 ) * 0.85 + ( lick - 0.5 ) * 0.35 * y;
        float body = 1.0 - smoothstep( 0.18, 0.92, edge );
        float top = 1.0 - smoothstep( 0.3 + n2 * 0.42, 0.95, y );
        float base = smoothstep( 0.0, 0.05, y );
        float a = body * top * base;
        // temperature: hottest in a narrow core just above the tip, cooling outward and upward
        float heat = clamp( a * 1.25 - y * 0.35 + ( n2 - 0.5 ) * 0.2, 0.0, 1.0 );
        float core = smoothstep( 0.55, 0.05, abs( x ) * 1.7 + y * 1.25 - n2 * 0.3 );
        // colour ramp authored in sRGB (what the eye sees), converted to linear for output
        vec3 soot = vec3( 0.36, 0.13, 0.05 );
        vec3 red = vec3( 0.86, 0.26, 0.05 );
        vec3 orange = vec3( 1.0, 0.5, 0.1 );
        vec3 yellow = vec3( 1.0, 0.76, 0.28 );
        vec3 hot = vec3( 1.0, 0.9, 0.62 );
        vec3 col = mix( soot, red, smoothstep( 0.0, 0.25, heat ) );
        col = mix( col, orange, smoothstep( 0.2, 0.55, heat ) );
        col = mix( col, yellow, smoothstep( 0.5, 0.85, heat ) );
        col = mix( col, hot, core * 0.65 );
        // sooty, semi-transparent tongues at the very top of the flame
        float sooty = smoothstep( 0.55, 0.95, y ) * ( 1.0 - core );
        col = mix( col, soot, sooty * 0.55 );
        float alpha = clamp( a * 1.7, 0.0, 1.0 ) * ( 0.8 + 0.2 * uSize ) * ( 1.0 - sooty * 0.35 );
        gl_FragColor = vec4( srgbToLinear( col ), alpha );
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  }));
  flame.frustumCulled = false;
  flame.renderOrder = 3;

  // glow halo
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowCanvas.height = 128;
  const g2d = glowCanvas.getContext('2d');
  const grad = g2d.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,140,50,0.55)');
  grad.addColorStop(0.3, 'rgba(240,90,20,0.16)');
  grad.addColorStop(1, 'rgba(200,60,10,0)');
  g2d.fillStyle = grad;
  g2d.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    // daylight: the halo is faint; additive blending over a bright sky otherwise washes out to white
    map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, opacity: 0.14,
  }));
  glow.renderOrder = 2;

  // light combustion smoke: instanced camera-facing puffs, recycled by age
  const PUFFS = 20;
  const puffGeo = new THREE.InstancedBufferGeometry();
  puffGeo.index = new THREE.PlaneGeometry(1, 1).index;
  puffGeo.setAttribute('position', new THREE.PlaneGeometry(1, 1).attributes.position);
  puffGeo.setAttribute('uv', new THREE.PlaneGeometry(1, 1).attributes.uv);
  const seeds = new Float32Array(PUFFS);
  for (let i = 0; i < PUFFS; i++) seeds[i] = i / PUFFS;
  puffGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  puffGeo.instanceCount = PUFFS;
  const smoke = new THREE.Mesh(puffGeo, new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uWind; uniform vec3 uTip; uniform float uLength; uniform float uSize;
      attribute float aSeed;
      varying vec2 vUv; varying float vAlpha; varying float vAge; varying float vSeed;
      void main() {
        vUv = uv;
        float age = fract( uTime * 0.04 + aSeed );
        vAge = age;
        vSeed = aSeed;
        float wob = sin( aSeed * 37.0 + uTime * 0.4 ) * ( 1.0 + age * 2.5 );
        // rises buoyantly at first, then is carried downwind and flattens out
        vec3 drift = vec3( uWind.x, 0.0, uWind.y ) * age * age * ( 55.0 + 40.0 * uWind.z );
        float rise = uLength * 0.85 + ( 1.0 - exp( -age * 3.0 ) ) * 24.0;
        vec3 c = uTip + vec3( 0.0, rise, 0.0 ) + drift + vec3( wob, 0.0, -wob * 0.6 );
        float size = uLength * ( 0.45 + age * 2.8 );
        vAlpha = smoothstep( 0.0, 0.1, age ) * ( 1.0 - smoothstep( 0.35, 1.0, age ) ) * ( 0.12 + 0.16 * uSize );
        vec4 mv = viewMatrix * vec4( c, 1.0 );
        // slow per-puff rotation breaks up the repeating silhouette
        float r = aSeed * 6.283 + uTime * 0.05 * ( aSeed - 0.5 );
        vec2 q = mat2( cos( r ), -sin( r ), sin( r ), cos( r ) ) * position.xy;
        mv.xy += q * size;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv; varying float vAlpha; varying float vAge; varying float vSeed;
      ${NOISE}
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float d = length( p );
        float n = fbm3( vUv * 3.0 + vSeed * 11.0 + uTime * 0.04 );
        float a = ( 1.0 - smoothstep( 0.3, 1.0, d + ( n - 0.5 ) * 0.6 ) ) * vAlpha;
        // sooty grey-brown near the flame, diluting to pale haze as it disperses
        vec3 col = mix( vec3( 0.2, 0.18, 0.16 ), vec3( 0.62, 0.6, 0.57 ), smoothstep( 0.05, 0.6, vAge ) );
        col *= 0.85 + 0.3 * n;
        gl_FragColor = vec4( col, a );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  smoke.frustumCulled = false;
  smoke.renderOrder = 4;

  group.add(flame, glow, smoke);

  let size = 0.5;
  return {
    group,
    setSize(v) {
      size = THREE.MathUtils.clamp(v, 0, 1);
    },
    update(dt) {
      // ease toward the requested size so month changes ramp the flame instead of jumping
      uniforms.uSize.value += (size - uniforms.uSize.value) * (1 - Math.exp(-1.5 * dt));
      const s = uniforms.uSize.value;
      const t = uniforms.uTime.value;
      const flicker = 1 + Math.sin(t * 13.7) * 0.04 + Math.sin(t * 5.3) * 0.05;
      uniforms.uLength.value = (5 + 11 * s) * flicker;
      glow.position.copy(tip).y += uniforms.uLength.value * 0.35;
      glow.scale.setScalar(uniforms.uLength.value * 1.5);
    },
    /** Flame length (m), used by audio for loudness. */
    get length() {
      return uniforms.uLength.value;
    },
  };
}
