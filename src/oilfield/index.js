import * as THREE from 'three';
import {
  BUND, ENTRANCE, EQUIPMENT, FENCES, FOOTPRINTS, PIPELINES, POWER_LINES, PROPS, PUMPJACK_ANCHORS, SIGNS, SITE, WINDSOCKS, ZONES,
} from './sitePlan.js';
import { ROAD_NET, heightAt, padAt, roadDistance } from '../environment/terrain.js';
import { buildEntrance } from './entrance.js';
import { buildContactShadows } from './contactShadows.js';
import { StaticBatcher } from './batcher.js';
import { placement } from './geometry.js';
import { createPumpjackField } from './pumpjacks.js';
import { buildPipelines } from './pipes.js';
import { buildFences } from './fences.js';
import { buildSigns } from './signs.js';
import { buildPower } from './power.js';
import { buildWindsocks } from './windsocks.js';

/** Ground level for a footprint: the pad grade if on a pad, else the terrain. */
function baseHeight(x, z) {
  const pad = padAt(x, z);
  return pad ? pad.level : heightAt(x, z);
}

/** Resolve world placement of every equipment item (parented items use the parent's frame). */
function place(equipment) {
  const byId = new Map(equipment.map((e) => [e.id, e]));
  for (const e of equipment) {
    if (e.parent) {
      const p = byId.get(e.parent);
      const [lx, lz] = e.local;
      const c = Math.cos(p.yaw);
      const s = Math.sin(p.yaw);
      e.x = p.x + lx * c + lz * s;
      e.z = p.z - lx * s + lz * c;
    }
    e.y = baseHeight(e.x, e.z);
    e.matrix = placement(e.x, e.y, e.z, e.yaw ?? 0);
  }
  return byId;
}

/** Footprints -> world blockers: oriented boxes { cx, cz, c, s, x0, z0, x1, z1 } or circles { x, z, r }. */
function footprints(e) {
  const c = Math.cos(e.yaw ?? 0);
  const s = Math.sin(e.yaw ?? 0);
  return (FOOTPRINTS[e.prop] ?? []).map((f) => {
    if (f.circle) {
      const [lx, lz, r] = f.circle;
      return { x: e.x + lx * c + lz * s, z: e.z - lx * s + lz * c, r };
    }
    const [x0, z0, x1, z1] = f.box;
    return { cx: e.x, cz: e.z, c, s, x0, z0, x1, z1 };
  });
}

/**
 * Build the whole facility. Returns the scene group, per-frame update, walk
 * blockers, the flare tip and audio emitter positions, and the Phase 3 equipment
 * registry (metadata + placeholder status; no live data in Phase 2).
 */
/** Contact-shadow decal for a placed item, from its first walk footprint (padded for blur). */
const SHADOW_STRENGTH = { Pickup: 0.7, Tank: 0.45, Cabin: 0.5, Pumpjack: 0.5 };
function contactShadow(e) {
  const f = FOOTPRINTS[e.prop]?.[0];
  if (!f) return null;
  const strength = SHADOW_STRENGTH[e.prop] ?? 0.42;
  if (f.circle) {
    const [, , r] = f.circle;
    return { x: e.x, z: e.z, y: e.y, yaw: 0, w: r * 2 + 1.6, d: r * 2 + 1.6, round: true, strength };
  }
  const [x0, z0, x1, z1] = f.box;
  const c = Math.cos(e.yaw ?? 0);
  const s = Math.sin(e.yaw ?? 0);
  const lx = (x0 + x1) / 2;
  const lz = (z0 + z1) / 2;
  return {
    x: e.x + lx * c + lz * s, z: e.z - lx * s + lz * c, y: e.y, yaw: e.yaw ?? 0,
    w: x1 - x0 + 1.4, d: z1 - z0 + 1.4, round: false, strength,
  };
}

/**
 * Danger plates wired to both long sides of a pumpjack's crank guard fence
 * (fence at local z = ±1.8 m, rails at 0.55 / 1.1 m). All share one atlas cell.
 */
const FENCE_SIGN = { w: 0.64, h: 0.44, y: 0.83, style: 'danger', art: 'pj-fence', title: 'Moving machinery',
  ar: 'آلات متحركة', lines: ['Keep clear while operating'], wall: true };
function fenceSigns(unit) {
  const ground = new THREE.Vector3().setFromMatrixPosition(unit.matrix).y;
  const yaw = new THREE.Euler().setFromRotationMatrix(unit.matrix, 'YXZ').y;
  return [1, -1].map((side) => {
    const p = new THREE.Vector3(-3.1, 0, 1.85 * side).applyMatrix4(unit.matrix);
    return { ...FENCE_SIGN, id: `SG-FENCE-${unit.id}${side}`, x: p.x, z: p.z, ground, face: side > 0 ? yaw : yaw + Math.PI };
  });
}

export function buildOilfield(kit, { renderer, lodDistance = 90 }) {
  const group = new THREE.Group();
  group.name = 'Oilfield';
  const batcher = new StaticBatcher();
  const byId = place(EQUIPMENT);
  const blockers = [];

  const anchor = (id, name) => {
    const e = byId.get(id);
    if (!e) throw new Error(`Unknown equipment ${id}`);
    const local = e.prop === 'Pumpjack'
      ? new THREE.Vector3(...PUMPJACK_ANCHORS[name])
      : kit.props.get(e.prop)?.anchors[name];
    if (!local) throw new Error(`Unknown anchor ${id}.${name}`);
    return local.clone().applyMatrix4(e.matrix);
  };

  // major equipment
  const units = [];
  for (const e of EQUIPMENT) {
    if (e.prop === 'Pumpjack') units.push({ matrix: e.matrix, speed: e.speed ?? 1, phase: e.phase ?? 0, id: e.id });
    else batcher.addProp(kit.props.get(e.prop), e.matrix);
    blockers.push(...footprints(e));
  }
  const pumpjacks = createPumpjackField(kit, units, { lodDistance });
  group.add(pumpjacks.group);

  // small props
  for (const [prop, x, z, yaw] of PROPS) {
    batcher.addProp(kit.props.get(prop), placement(x, baseHeight(x, z), z, yaw), { layer: prop === 'Barrier' ? 'main' : 'detail' });
    if (prop === 'Barrier') {
      blockers.push({ cx: x, cz: z, c: Math.cos(yaw), s: Math.sin(yaw), x0: -0.3, z0: -1.5, x1: 0.3, z1: 1.5 });
    }
  }

  const ctx = { batcher, kit, anchor, heightAt, roadDistance, renderer };
  const pipeStats = buildPipelines(PIPELINES, ctx);
  const fences = buildFences(FENCES, BUND, ctx);
  const signs = buildSigns([...SIGNS, ...units.flatMap(fenceSigns)], ctx);
  const power = buildPower(POWER_LINES, ctx);
  const socks = buildWindsocks(WINDSOCKS, ctx);
  const entrance = buildEntrance(ENTRANCE, { ...ctx, roadNet: ROAD_NET });
  blockers.push(...power.blockers.map((b) => ({ x: b.circle[0], z: b.circle[1], r: b.circle[2] })));
  blockers.push(...fences.blockers, ...entrance.blockers);

  const b = ENTRANCE.booth;
  const mo = ENTRANCE.monument;
  const shadows = buildContactShadows([
    ...EQUIPMENT.map(contactShadow).filter(Boolean),
    { x: b.x, z: b.z, y: heightAt(b.x, b.z), yaw: 0, w: b.sx + 1.6, d: b.sz + 1.6, round: false, strength: 0.45 },
    { x: mo.x, z: mo.z, y: heightAt(mo.x, mo.z), yaw: mo.face, w: mo.w + 2.2, d: 2.2, round: false, strength: 0.4 },
  ]);

  const statics = batcher.build('Facility');
  group.add(statics.group, fences.mesh, signs.mesh, power.wires, socks.mesh, entrance.markings, entrance.sign, shadows);

  // Phase 3 hooks: metadata registry with canonical P-101 Digital Twin asset entry
  const ps101 = byId.get('PS-101');
  const p101World = {
    x: +ps101.x.toFixed(2),
    y: +ps101.y.toFixed(2),
    z: +(ps101.z + 0.7).toFixed(2),
    yaw: +(ps101.yaw ?? 0).toFixed(3),
  };
  const registry = [
    ...EQUIPMENT.map((e) => ({
      id: e.id,
      name: e.name,
      type: e.type,
      zone: e.zone,
      zoneName: ZONES[e.zone]?.name,
      position: { x: +e.x.toFixed(2), y: +e.y.toFixed(2), z: +e.z.toFixed(2) },
      yaw: +(e.yaw ?? 0).toFixed(3),
      status: e.status,
    })),
    {
      id: 'P-101',
      tag: 'P-101A',
      parentSkid: 'PS-101',
      name: 'Crude Oil Transfer Centrifugal Pump P-101',
      type: 'centrifugal-pump',
      zone: 'GC-1',
      zoneName: ZONES['GC-1']?.name,
      position: { x: p101World.x, y: p101World.y, z: p101World.z },
      yaw: p101World.yaw,
      digitalTwin: true,
      status: { state: 'digital-twin-ready', source: 'static-catalog', note: 'Telemetry available in Phase 4' },
    },
  ];
  const anchors = new THREE.Group();
  anchors.name = 'EquipmentAnchors';
  for (const r of registry) {
    const o = new THREE.Object3D();
    o.name = r.id;
    o.position.set(r.position.x, r.position.y, r.position.z);
    o.rotation.y = r.yaw;
    o.userData.equipment = r;
    anchors.add(o);
  }
  group.add(anchors);

  const flareTip = anchor('FL-101', 'tip');
  const audio = {
    pumpjacks: units.map((u, i) => ({ id: u.id, position: anchor(u.id, 'motor'), index: i, speed: u.speed, phase: u.phase })),
    process: [anchor('PS-101', 'suction').setY(byId.get('PS-101').y + 1.2), new THREE.Vector3(byId.get('SEP-101').x, byId.get('SEP-101').y + 2, byId.get('SEP-101').z - 5)],
    electrical: EQUIPMENT.filter((e) => e.prop === 'ElecSkid').map((e) => new THREE.Vector3(e.x, e.y + 1.2, e.z)),
  };

  return {
    group,
    site: SITE,
    registry,
    p101Placement: p101World,
    blockers,
    flareTip,
    audio,
    pumpjacks,
    detail: statics.detail,
    update(t, dt, shadowCentre, shadowRadius, viewer) {
      pumpjacks.update(t, shadowCentre, shadowRadius, viewer);
      socks.update(dt);
    },
    /** Moving shadow casters inside the shadow region (decides whether a cached shadow map needs refreshing). */
    animatedCasters(centre, radius) {
      const r2 = radius * radius;
      const socksIn = WINDSOCKS.filter(([x, z]) => (x - centre.x) ** 2 + (z - centre.z) ** 2 < r2).length;
      return { pumpjacks: pumpjacks.classes.near, windsocks: socksIn };
    },
    stats: {
      batches: statics.group.children.length,
      batchedTriangles: Math.round(batcher.stats.triangles),
      pieces: batcher.stats.pieces,
      pumpjacks: pumpjacks.stats,
      pipelines: pipeStats,
      fenceMetres: Math.round(fences.stats.metres),
      signs: signs.count,
      blockers: blockers.length,
      poles: power.stats.poles,
    },
  };
}
