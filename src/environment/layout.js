import * as THREE from 'three';
import { SITE } from '../oilfield/sitePlan.js';

// Viewer layout in metres (Three.js: +Y up). Fictional site, not a real facility.
// Facility placement lives in src/oilfield/sitePlan.js.

/**
 * VR arrival point: on the R-GC access road shoulder, ~22 m before the GC-1 main
 * gate, facing into the facility (gate, separators, tank farm, flare beyond).
 */
export const SPAWN = new THREE.Vector3(44.4, 0, -46);
export const SPAWN_LOOK_AT = new THREE.Vector3(43.5, 0, -100);

/** Desktop start: a few metres behind the VR spawn at eye level, orbiting a point inside the facility. */
export const DESKTOP_START = { pos: [47.6, 2.1, -36.5], target: [42.5, 5, -96] };

/** Info station (month panel + chart): left of the road, angled toward the arrival point. */
export const STATION_POSITION = new THREE.Vector3(38.4, 0, -50.2);

/** Late-afternoon sun: low, warm, from the west-south-west so the beams cast long shadows. */
export const SUN_DIRECTION = new THREE.Vector3(-0.78, 0.36, 0.52).normalize();

/** Walkable disc (VR locomotion is clamped to it). */
export const WALK_CENTER = new THREE.Vector2(SITE.center.x, SITE.center.z);
export const WALK_RADIUS = SITE.walkRadius;
