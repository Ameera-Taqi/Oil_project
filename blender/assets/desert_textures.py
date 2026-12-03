"""Tileable ground textures for the web scene (sand + compacted gravel pad/road).

These are not meshes: they are written straight to public/assets/textures as
JPEGs and consumed by the Three.js terrain material.
"""
import os

from lib import textures as T

NAME = 'DesertTextures'
TEXTURE_ONLY = True

SETS = {
    'sand': (T.desert_sand, 1024, 101),
    'gravel': (T.compacted_gravel, 1024, 202),
}


def build(ctx):
    written = {}
    for key, (recipe, size, seed) in SETS.items():
        tex = recipe(size, seed)
        for kind, data, cs in (('color', tex['color'], 'sRGB'), ('normal', tex['normal'], 'Non-Color'),
                               ('rough', tex['rough'], 'Non-Color')):
            img = T.to_blender_image(f'{key}_{kind}', data, cs)
            path = os.path.join(ctx.web_tex_dir, f'{key}_{kind}.jpg')
            T.save_image(img, path, 'JPEG', quality=80 if kind == 'normal' else 88)
            written[f'{key}_{kind}'] = {'path': os.path.relpath(path, ctx.root), 'size': [size, size],
                                        'bytes': os.path.getsize(path)}
    return dict(objects=[], textures=written, meta={'asset': NAME})
