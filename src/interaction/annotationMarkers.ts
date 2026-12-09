import * as THREE from 'three';
import type { SpatialAnnotation } from '../domain/annotations';
import type { InteractiveAssetRig, PickTargetMetadata } from './interactiveAssetRig';

type Badge = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

/** Billboards are world-sized, but positions are always derived from the current component frame.
 * The small numbered textures are immutable. Updating positions, notes, filters or selection
 * never repaints a canvas; slots and geometry are reused across document edits. */
export class AnnotationMarkers {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.PlaneGeometry(.16, .16);
  private badges: Badge[] = [];
  private records: readonly SpatialAnnotation[] = [];
  private selected: string | null = null;
  private componentFilter: string | null = null;

  constructor(scene: THREE.Scene, private readonly rig: Pick<InteractiveAssetRig, 'getVisibleComponentNode'>) {
    this.group.name = 'P101_AssessmentAnnotations';
    scene.add(this.group);
  }
  setAnnotations(records: readonly SpatialAnnotation[]) {
    this.records = records;
    while (this.badges.length > records.length) this.release(this.badges.pop()!);
    records.forEach((a, i) => {
      const mesh = this.badges[i] ?? this.add(i + 1);
      mesh.userData.pickTarget = { kind: 'annotation', assetId: a.assetId, annotationId: a.id,
        componentId: a.anchor.componentId } satisfies PickTargetMetadata;
      mesh.visible = false;
    });
  }
  setSelected(id: string | null) { this.selected = id; }
  setFilter(componentId: string | null) { this.componentFilter = componentId; }
  getPickableObjects() { return this.group.visible ? this.badges.filter(b => b.visible) : []; }
  update(viewer: THREE.Vector3) {
    if (!this.group.visible) return;
    this.records.forEach((a, i) => {
      const mesh = this.badges[i];
      const frame = (!this.componentFilter || this.componentFilter === a.anchor.componentId)
        ? this.rig.getVisibleComponentNode(a.anchor.componentId) : null;
      mesh.visible = !!frame;
      if (!frame) return;
      const p = a.anchor.localPosition;
      mesh.position.set(p.x, p.y, p.z).applyMatrix4(frame.matrixWorld);
      mesh.lookAt(viewer);
      const selected = this.selected === a.id;
      mesh.material.color.setHex(selected ? 0xffc66d : 0xb9ebff);
      mesh.scale.setScalar(selected ? 1.3 : 1);
      mesh.updateMatrixWorld();
    });
  }
  private add(n: number) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#172734'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(32, 32, 28, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 33px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 32, 33, 48);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({
      map, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    }));
    mesh.renderOrder = 935; this.group.add(mesh); this.badges.push(mesh); return mesh;
  }
  private release(mesh: Badge) {
    mesh.removeFromParent(); mesh.material.map?.dispose(); mesh.material.dispose();
  }
  dispose() {
    this.setAnnotations([]); this.geometry.dispose(); this.group.removeFromParent();
  }
}
