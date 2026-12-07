"""Asset pipeline stages shared by every generated asset."""
import json
import math
import os

import bpy
from mathutils import Vector

from . import geo


def reset_scene(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    scene = bpy.context.scene
    scene.name = name
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    return scene


# --------------------------------------------------------------------------- ambient occlusion


def bake_vertex_ao(objects, samples=48, distance=1.5, ground=True, ground_size=60):
    """Bake AO into a per-corner colour attribute (exported as glTF COLOR_0).

    Gives contact shadowing and crevice darkening on Quest at zero runtime cost.
    Returns False (and leaves meshes untouched) if Cycles is unavailable.
    """
    try:
        import addon_utils
        addon_utils.enable('cycles', default_set=True)
        scene = bpy.context.scene
        scene.render.engine = 'CYCLES'
    except Exception as exc:  # noqa: BLE001
        print(f'[ao] Cycles unavailable, skipping AO bake: {exc}')
        return False

    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.world = scene.world or bpy.data.worlds.new('BakeWorld')
    scene.render.bake.target = 'VERTEX_COLORS'
    scene.render.bake.use_selected_to_active = False
    if hasattr(scene.world, 'light_settings'):
        scene.world.light_settings.distance = distance

    plane = None
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=ground_size, location=(0, 0, 0))
        plane = bpy.context.active_object

    for obj in objects:
        me = obj.data
        for attr in list(me.color_attributes):
            me.color_attributes.remove(attr)
        attr = me.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
        me.color_attributes.active_color = attr
        with bpy.context.temp_override(active_object=obj, object=obj, selected_objects=[obj],
                                       selected_editable_objects=[obj]):
            bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        # Lift the floor so AO reads as soft contact shadow rather than black.
        data = [0.0] * (len(attr.data) * 4)
        attr.data.foreach_get('color', data)
        for i in range(0, len(data), 4):
            for c in range(3):
                data[i + c] = 0.35 + 0.65 * data[i + c]
        attr.data.foreach_set('color', data)

    if plane is not None:
        bpy.data.objects.remove(plane, do_unlink=True)
    return True


# --------------------------------------------------------------------------- previews


def _look_at(cam, target):
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def render_previews(shots, out_dir, frame, ground_material=None, res=(1280, 720), ground_size=80):
    """shots: [(name, camera_location, target, lens_mm)]"""
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    if hasattr(scene, 'eevee'):
        scene.eevee.taa_render_samples = 48
    scene.frame_set(frame)

    world = bpy.data.worlds.new('PreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.42, 0.6, 0.85, 1)
    bg.inputs['Strength'].default_value = 0.9
    scene.world = world

    sun_data = bpy.data.lights.new('PreviewSun', 'SUN')
    sun_data.energy = 4.5
    sun_data.color = (1.0, 0.9, 0.78)
    sun_data.angle = math.radians(1.5)
    sun = bpy.data.objects.new('PreviewSun', sun_data)
    sun.rotation_euler = (math.radians(58), 0, math.radians(-35))
    scene.collection.objects.link(sun)

    temp = [sun]
    if ground_material is not None:
        bpy.ops.mesh.primitive_plane_add(size=ground_size, location=(0, 0, -0.001))
        g = bpy.context.active_object
        geo.box_uv(g, tile=3.0)
        g.data.materials.append(ground_material)
        temp.append(g)

    cam_data = bpy.data.cameras.new('PreviewCam')
    cam = bpy.data.objects.new('PreviewCam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    temp.append(cam)

    os.makedirs(out_dir, exist_ok=True)
    paths = []
    for name, loc, target, lens in shots:
        cam.location = loc
        cam_data.lens = lens
        _look_at(cam, target)
        path = os.path.join(out_dir, f'{name}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        paths.append(path)

    for o in temp:
        bpy.data.objects.remove(o, do_unlink=True)
    scene.world = None
    return paths


# --------------------------------------------------------------------------- export & report


def export_glb(path, draco=True, image_format='WEBP', quality=85, ktx2=True):
    """KTX2 (KHR_texture_basisu) stays GPU-compressed on Quest: ~6x less texture memory
    and no main-thread image decode. WebP is embedded as the fallback."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_image_format=image_format,
        export_image_quality=quality,
        export_image_add_compressed_images=ktx2,
        export_compressed_images_type='KTX2',
        export_compressed_images_fallback=False,
        export_use_ktx_compression=ktx2,  # Zstandard supercompression on UASTC (normal/ORM) maps
        export_ktx_zstd_level=19,
        export_vertex_color='ACTIVE',
        export_animations=True,
        export_animation_mode='SCENE',
        export_anim_scene_split_object=False,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_draco_mesh_compression_enable=draco,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_extras=True,
    )
    return path


def optimize_glb(path, root, draco=True):
    """Post-export with glTF-Transform (project devDependency): drop the unused WebP copies the
    exporter embeds next to KTX2 images, then Draco-compress geometry. Skipped if Node is missing."""
    import shutil
    import subprocess
    cli = os.path.join(root, 'node_modules', '.bin', 'gltf-transform')
    if not os.path.exists(cli) or shutil.which('node') is None:
        print('[optimize] gltf-transform not found (run npm install); keeping raw export')
        return False
    tmp = path + '.tmp.glb'
    steps = [[cli, 'prune', '--keep-leaves', path, tmp]]
    steps.append([cli, 'draco', tmp, path] if draco else [cli, 'copy', tmp, path])
    for cmd in steps:
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            print(f'[optimize] {" ".join(cmd[1:2])} failed: {res.stderr.strip()[:400]}')
            return False
    os.remove(tmp)
    return True


def write_report(path, objects, glb_path, extra=None):
    mats, images = {}, {}
    total = 0
    per_obj = {}
    for obj in objects:
        tris = geo.triangle_count(obj)
        total += tris
        per_obj[obj.name] = {'triangles': tris, 'materials': [m.name for m in obj.data.materials if m]}
        for m in obj.data.materials:
            if not m:
                continue
            mats[m.name] = True
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image:
                    images[n.image.name] = list(n.image.size)
    report = {
        'glb': os.path.relpath(glb_path),
        'glb_bytes': os.path.getsize(glb_path),
        'glb_mb': round(os.path.getsize(glb_path) / 1048576, 2),
        'triangles_total': total,
        'objects': per_obj,
        'material_count': len(mats),
        'materials': sorted(mats),
        'textures': images,
        'texture_count': len(images),
    }
    if extra:
        report.update(extra)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(report, f, indent=2)
    return report
