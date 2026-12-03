import * as THREE from 'three';

// Scene layout in metres (Three.js: +Y up). Fictional site, not a real facility.

export const PUMPJACK_POSITION = new THREE.Vector3(0, 0, -12);

/** Player spawn and the point it faces. */
export const SPAWN = new THREE.Vector3(3.5, 0, 6);
export const SPAWN_LOOK_AT = new THREE.Vector3(0.5, 0, -12);

/** Late-afternoon sun: low, warm, from the left so the beam silhouette casts long shadows. */
export const SUN_DIRECTION = new THREE.Vector3(-0.78, 0.36, 0.52).normalize();

export const PAD = { cx: 1, cz: -12, halfX: 20, halfZ: 13 };

/** Access road centreline, leaving the pad's east edge and fading into the dunes. */
export const ROAD_POINTS = [
  [14, -6], [24, -2], [40, -6], [70, -26], [120, -70], [190, -130], [300, -215], [460, -330], [700, -500],
].map(([x, z]) => new THREE.Vector2(x, z));

/** Areas the player cannot walk into (foundation + guard fence + wellhead pad). */
export const BLOCKERS = [{ minX: -6.3, maxX: 5.5, minZ: -14.1, maxZ: -9.9 }];

export const FLARE_POSITION = new THREE.Vector3(-190, 0, -170);
export const WALK_RADIUS = 260;
