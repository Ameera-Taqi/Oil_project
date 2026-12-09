import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpatialAnnotation } from '../src/domain/annotations';
import { AnnotationMarkers } from '../src/interaction/annotationMarkers';
import type { InteractiveAssetRig } from '../src/interaction/interactiveAssetRig';
import { PointerAndXrPicker } from '../src/interaction/pointerAndXrPicker';
import type { SpatialMarkers } from '../src/interaction/spatialMarkers';
import type { VrSpatialPanel } from '../src/interaction/vrSpatialPanel';
import { VrAssessmentPages, type VrAssessmentPage } from '../src/interaction/vrAssessmentPages';
import { createMemoryAssessmentRepository } from '../src/providers/assessment/assessmentRepository';
import { createStaticAssetCatalogProvider } from '../src/providers/catalog/p101';
import { worldToLocal } from '../src/services/annotationTransforms';
import { createAssessmentService } from '../src/services/assessmentService';
import { createTwinStore } from '../src/services/twinStore';
import { observeAssessment } from '../src/ui/assessmentPresentation';

const catalog = createStaticAssetCatalogProvider();
const componentId = 'P-101:electric_motor';
const manual = { assetId: 'P-101', equipmentTag: 'P-101A', equipmentName: 'Pump', title: 'Review pump', purpose: 'Review mounting' };
const pin: SpatialAnnotation = { id: 'pin', assessmentId: 'assessment', assetId: 'P-101', anchor: { componentId,
  localPosition: { x: .2, y: .4, z: -.3 } }, sensorId: null, inspectionPointId: null, title: 'Motor', text: '',
  category: 'general', priority: 'NOT_ASSIGNED', createdAtMs: 1, updatedAtMs: 1 };
afterEach(() => vi.unstubAllGlobals());

describe('assessment presentation and interaction', () => {
  it('updates pins from visible component frames without repainting, and releases owned resources', () => {
    const paint = vi.fn();
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({
      beginPath() {}, arc() {}, fill() {}, stroke() {}, fillText: paint,
    }) }) });
    const frame = new THREE.Group();
    frame.position.set(1, 2, 3); frame.scale.set(2, 3, 4); frame.rotation.y = Math.PI / 3;
    frame.updateMatrixWorld();
    const markers = new AnnotationMarkers(new THREE.Scene(), { getVisibleComponentNode: () => frame.visible ? frame : null });
    const viewer = new THREE.Vector3(5, 6, 7);
    markers.setAnnotations([pin]); markers.update(viewer);
    const [badge] = markers.getPickableObjects();
    const world = new THREE.Vector3(.2, .4, -.3).applyMatrix4(frame.matrixWorld);
    expect(badge.position.distanceTo(world)).toBeLessThan(1e-10);
    // The same anchor follows the moving replica, and selection is material/scale only.
    frame.position.x += 8; frame.updateMatrixWorld();
    markers.setSelected(pin.id); markers.setAnnotations([{ ...pin, text: 'Updated' }]); markers.update(viewer);
    expect(badge.position.x).toBeCloseTo(world.x + 8); expect(badge.scale.x).toBeGreaterThan(1);
    markers.setFilter('other'); markers.update(viewer); expect(markers.getPickableObjects()).toHaveLength(0);
    markers.setFilter(null); frame.visible = false; markers.update(viewer); expect(badge.visible).toBe(false);
    expect(paint).toHaveBeenCalledTimes(1);
    const releaseMap = vi.spyOn(badge.material.map!, 'dispose'), releaseGeo = vi.spyOn(badge.geometry, 'dispose');
    markers.dispose();
    expect(releaseMap).toHaveBeenCalledOnce(); expect(releaseGeo).toHaveBeenCalledOnce();
    expect(markers.group.parent).toBeNull();
  });

  it('resolves desktop and XR placement through the real raycaster instead of selecting the component', () => {
    const frame = new THREE.Group(); frame.position.z = -4; frame.scale.set(1, 2, 3);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    frame.add(mesh); frame.updateMatrixWorld(true);
    mesh.userData.pickTarget = { kind: 'component', assetId: 'P-101', componentId };
    const store = createTwinStore(catalog);
    const camera = new THREE.PerspectiveCamera(60, 1, .01, 100);
    const ctrl = new THREE.Group() as THREE.XRTargetRaySpace;
    const emitter = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) });
    const getOtherMarkers = vi.fn(() => []);
    let placing = true;
    const anchors: unknown[] = [];
    const picker = new PointerAndXrPicker({
      renderer: { xr: { isPresenting: false } } as THREE.WebGLRenderer, camera, domElement: emitter as unknown as HTMLElement, store,
      rig: { getPickableMeshes: () => [mesh] } as unknown as InteractiveAssetRig,
      markers: { getPickableObjects: getOtherMarkers } as unknown as SpatialMarkers,
      vrPanel: { group: { visible: false }, syncVisibility() {} } as unknown as VrSpatialPanel,
      controllers: [{ controller: ctrl, rayLine: new THREE.Line() }], placingAnnotation: () => placing,
      onPlaceAnnotation: (id, world) => anchors.push({ id, point: worldToLocal(world, frame.matrixWorld.elements) }),
    });
    const click = () => {
      for (const type of ['pointerdown', 'pointerup']) emitter.dispatchEvent(Object.assign(new Event(type), { button: 0, clientX: 50, clientY: 50 }));
    };
    click(); ctrl.dispatchEvent({ type: 'selectstart', data: null } as unknown as THREE.Event<'selectstart'> & { data: XRInputSource });
    expect(getOtherMarkers).not.toHaveBeenCalled();
    expect(anchors).toEqual(Array(2).fill({ id: componentId, point: { x: 0, y: 0, z: .5 } }));
    expect(store.getState().selection.componentId).toBeNull();
    placing = false; click(); expect(store.getState().selection.componentId).toBe(componentId);
    picker.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
  });

  it('shares record reads and never fetches a full document on selection/typing', async () => {
    const service = createAssessmentService({ catalog, repository: createMemoryAssessmentRepository() });
    const { id } = await service.createManualAssessment(manual);
    const read = vi.spyOn(service, 'get'), receive = vi.fn(), error = vi.fn();
    const disposeA = observeAssessment(service, receive, error), disposeB = observeAssessment(service, vi.fn(), error);
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(1);
    const pending = service.saveDraft(id, { notes: 'Pending' }, 60_000);
    service.store.setMode('place_annotation'); service.store.selectInspectionPoint(null);
    expect(read).toHaveBeenCalledTimes(1);
    await service.flushDraft(id); await pending;
    expect(read).toHaveBeenCalledTimes(2);
    expect(receive.mock.lastCall?.[0].generalNotes).toBe('Pending');
    disposeA(); disposeB(); expect(error).not.toHaveBeenCalled();
  });

  it('offers paginated VR actions, template-only observations, and no edits on completed records', async () => {
    const service = createAssessmentService({ catalog, repository: createMemoryAssessmentRepository() });
    for (let n = 0; n < 6; n++) await service.createManualAssessment(manual);
    const id = service.store.getState().activeAssessmentId!;
    let page: VrAssessmentPage = 'assessment_list';
    const pages = new VrAssessmentPages({ service, catalog, change() {}, navigate: next => { page = next; }, selectedComponent: () => componentId });
    pages.enterList();
    const action = (suffix: string) => pages.actions(page).find(a => a.id === `asm_${suffix}`);
    await vi.waitFor(() => expect(action('next')).toBeDefined());
    action('next')!.onTrigger(); expect(action('prev')).toBeDefined();
    page = 'assessment';
    action('next_template')!.onTrigger(); action('add_template')!.onTrigger();
    await vi.waitFor(async () => expect((await service.get(id))?.observations).toHaveLength(1));
    expect((await service.get(id))?.observations[0]).toMatchObject({ category: 'observed_virtual', componentId });
    action('place')!.onTrigger(); expect(service.store.getState().mode).toBe('place_annotation');
    action('evidence')!.onTrigger(); expect(service.store.getState().mode).toBe('review');
    await service.complete(id, true); action('overview')!.onTrigger();
    expect(action('place')).toBeUndefined(); expect(action('add_template')).toBeUndefined();
    pages.dispose();
  });
});
