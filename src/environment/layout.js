import * as THREE from 'three';
import { SITE } from '../oilfield/sitePlan.js';

// Viewer layout in metres (Three.js: +Y up). Fictional site, not a real facility.
// Facility placement lives in src/oilfield/sitePlan.js.

/** Player spawn (beside Well Pad A and the info station) and the point it faces (pumpjack EO-W01). */
export const SPAWN = new THREE.Vector3(3.5, 0, 6);
export const SPAWN_LOOK_AT = new THREE.Vector3(0.5, 0, -12);

/** Late-afternoon sun: low, warm, from the west-south-west so the beams cast long shadows. */
export const SUN_DIRECTION = new THREE.Vector3(-0.78, 0.36, 0.52).normalize();

/** Walkable disc (VR locomotion is clamped to it). */
export const WALK_CENTER = new THREE.Vector2(SITE.center.x, SITE.center.z);
export const WALK_RADIUS = SITE.walkRadius;
