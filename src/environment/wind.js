import * as THREE from 'three';

/**
 * One wind state shared by every animated element (shrubs, windsocks, flare,
 * smoke, clouds, audio). Prevailing Kuwaiti wind is north-westerly (the Shamal),
 * blowing toward the south-east.
 */
export const WIND = {
  direction: new THREE.Vector2(0.72, 0.69).normalize(), // XZ, blowing toward +X/+Z (south-east)
  strength: 0.55, // 0..1 gust-modulated each frame
  uniforms: {
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector3(0.72, 0.69, 0.55) },
  },
};

export function updateWind(t) {
  const gust = 0.5 + 0.22 * Math.sin(t * 0.31) + 0.12 * Math.sin(t * 0.83 + 1.3) + 0.06 * Math.sin(t * 2.1);
  WIND.strength = THREE.MathUtils.clamp(gust, 0.15, 1);
  WIND.uniforms.uTime.value = t;
  WIND.uniforms.uWind.value.set(WIND.direction.x, WIND.direction.y, WIND.strength);
}

/**
 * Vertex sway for instanced vegetation: displacement grows with height above the
 * instance origin; each instance gets its own phase from its world position.
 */
export function applySway(material, { amplitude = 0.08, height = 1 } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WIND.uniforms.uTime;
    shader.uniforms.uWind = WIND.uniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 iPos = vec2( instanceMatrix[3][0], instanceMatrix[3][2] );
          // world wind direction expressed in the instance's local frame (rotation + uniform scale)
          vec3 tw = transpose( mat3( instanceMatrix ) ) * vec3( uWind.x, 0.0, uWind.y );
          vec3 windLocal = tw / max( dot( tw, tw ), 1e-4 );
        #else
          vec2 iPos = vec2( 0.0 );
          vec3 windLocal = vec3( uWind.x, 0.0, uWind.y );
        #endif
        float hw = clamp( position.y / ${height.toFixed(3)}, 0.0, 1.0 );
        float ph = dot( iPos, vec2( 0.37, 0.21 ) );
        float sway = ( sin( uTime * 1.7 + ph ) * 0.6 + sin( uTime * 3.9 + ph * 1.7 ) * 0.25 + 0.35 ) * uWind.z;
        transformed += windLocal * sway * ${amplitude.toFixed(3)} * hw * hw;`);
  };
  material.customProgramCacheKey = () => `sway-${amplitude}-${height}`;
  return material;
}
