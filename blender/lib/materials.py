"""Reusable glTF-compatible PBR materials backed by procedural textures.

Node layouts follow the patterns the Blender glTF exporter recognises:
  Image -> Base Color, Image(ORM) -> Separate Color -> G: Roughness, B: Metallic,
  Image(normal) -> Normal Map -> Normal.
Generated textures are written to `tex_dir` so the .blend stays editable.
"""
import os
import bpy

from . import textures as T

_cache = {}


def _image(name, data, tex_dir, colorspace, fmt='PNG'):
    key = ('img', name)
    if key in _cache:
        return _cache[key]
    img = T.to_blender_image(name, data, colorspace)
    ext = 'png' if fmt == 'PNG' else 'jpg'
    T.save_image(img, os.path.join(tex_dir, f'{name}.{ext}'), fmt)
    _cache[key] = img
    return img


def texture_set(name, recipe, size, seed, tex_dir, detail_size=512, **kw):
    """Colour at `size`; normal and ORM at `detail_size` (they are UASTC on the GPU, 4x the cost of ETC1S colour)."""
    key = ('set', name)
    if key not in _cache:
        tex = recipe(size, seed, **kw)
        f = max(size // detail_size, 1)
        _cache[key] = dict(
            color=_image(f'{name}_color', tex['color'], tex_dir, 'sRGB'),
            orm=_image(f'{name}_orm', T.downsample(T.orm(tex), f), tex_dir, 'Non-Color'),
            normal=_image(f'{name}_normal', T.downsample_normal(tex['normal'], f), tex_dir, 'Non-Color'),
        )
    return _cache[key]


def pbr(name, maps=None, color=(0.8, 0.8, 0.8), roughness=0.5, metallic=0.0, normal_strength=1.0):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True  # exported as single-sided: halves overdraw on Quest
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    out.location = (400, 0)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.location = (100, 0)
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic

    if maps:
        uv = nt.nodes.new('ShaderNodeUVMap')
        uv.location = (-900, 0)
        uv.uv_map = 'UVMap'

        def img_node(img, y):
            n = nt.nodes.new('ShaderNodeTexImage')
            n.image = img
            n.location = (-600, y)
            nt.links.new(uv.outputs['UV'], n.inputs['Vector'])
            return n

        c = img_node(maps['color'], 300)
        nt.links.new(c.outputs['Color'], bsdf.inputs['Base Color'])

        o = img_node(maps['orm'], 0)
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        sep.location = (-300, 0)
        nt.links.new(o.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

        n = img_node(maps['normal'], -300)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.location = (-300, -300)
        nm.inputs['Strength'].default_value = normal_strength
        nt.links.new(n.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


def industrial_library(tex_dir, quality='high'):
    """The shared oilfield material palette. Returns {key: bpy.types.Material}."""
    hi = 1024 if quality == 'high' else 512
    lo = 512 if quality == 'high' else 256
    teal = texture_set('paint_teal', T.weathered_paint, hi, 11, tex_dir, paint_hex='#405c63', rust_amount=0.3)
    yellow = texture_set('paint_yellow', T.weathered_paint, hi, 23, tex_dir, paint_hex='#c4952c', rust_amount=0.32,
                         grime_amount=0.55)
    grey = texture_set('paint_grey', T.weathered_paint, lo, 37, tex_dir, paint_hex='#7d8184', rust_amount=0.2)
    # pumpjack livery: signal-red moving parts, structural-blue Samson post
    crimson = texture_set('paint_crimson', T.weathered_paint, hi, 29, tex_dir, paint_hex='#a8261b', rust_amount=0.26,
                          grime_amount=0.5)
    blue = texture_set('paint_blue', T.weathered_paint, hi, 31, tex_dir, paint_hex='#2b5c97', rust_amount=0.22)
    steel = texture_set('steel_dark', T.dark_steel, lo, 41, tex_dir)
    conc = texture_set('concrete', T.concrete, hi, 53, tex_dir)
    return {
        'paint_teal': pbr('M_PaintTeal', teal),
        'paint_yellow': pbr('M_PaintYellow', yellow),
        'paint_grey': pbr('M_PaintGrey', grey),
        'paint_crimson': pbr('M_PaintCrimson', crimson),
        'paint_blue': pbr('M_PaintBlue', blue),
        'steel': pbr('M_SteelDark', steel),
        'concrete': pbr('M_Concrete', conc, normal_strength=0.8),
        'chrome': pbr('M_PolishedSteel', None, color=(0.75, 0.75, 0.74), roughness=0.18, metallic=1.0),
        'bronze': pbr('M_Bronze', None, color=(0.74, 0.50, 0.22), roughness=0.26, metallic=1.0),
        'rubber': pbr('M_Rubber', None, color=(0.04, 0.04, 0.04), roughness=0.75, metallic=0.0),
    }


def facility_library(tex_dir, quality='high'):
    """Industrial palette plus the materials used by tanks, buildings and vehicles."""
    lib = industrial_library(tex_dir, quality)
    hi = 1024 if quality == 'high' else 512
    lo = 512 if quality == 'high' else 256
    white = texture_set('paint_white', T.weathered_paint, hi, 61, tex_dir, paint_hex='#d8d4c8', rust_amount=0.14,
                        grime_amount=0.8)
    galv = texture_set('galvanized', T.galvanized, lo, 67, tex_dir)
    clad = texture_set('cladding', T.cladding, lo, 71, tex_dir)
    vehicle = texture_set('paint_vehicle', T.weathered_paint, lo, 79, tex_dir, paint_hex='#e9e8e3', rust_amount=0.0,
                          grime_amount=0.45, gloss=0.22, normal_strength=0.5)
    lib.update({
        'paint_white': pbr('M_PaintWhite', white),
        'galvanized': pbr('M_Galvanized', galv),
        'cladding': pbr('M_Cladding', clad),
        'vehicle': pbr('M_VehiclePaint', vehicle),
        'glass': pbr('M_Glass', None, color=(0.03, 0.035, 0.04), roughness=0.06, metallic=0.5),
        'red': pbr('M_PaintRed', None, color=(0.42, 0.06, 0.04), roughness=0.5, metallic=0.0),
        'lens': pbr('M_Lens', None, color=(0.9, 0.55, 0.12), roughness=0.2, metallic=0.0),
    })
    return lib
