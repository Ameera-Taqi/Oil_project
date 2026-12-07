"""Asset build entry point. Run through Blender in background mode:

    blender -b --factory-startup -P blender/build.py -- <asset> [--quality high|low]
                                                      [--no-previews] [--no-ao] [--no-draco]

or simply `npm run assets` / `npm run assets:pumpjack` (see scripts/blender.mjs).

Outputs per asset:
    blender/source/<asset>.blend          editable source
    blender/previews/<asset>/*.png        preview renders
    blender/reports/<asset>.json          triangle/material/texture/size report
    public/assets/models/<asset>.glb      optimized runtime asset
"""
import argparse
import importlib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import bpy  # noqa: E402

from lib import materials, pipeline  # noqa: E402
from lib import textures as T  # noqa: E402

ASSETS = {
    'pumpjack': 'assets.pumpjack',
    'oilfield_kit': 'assets.oilfield_kit',
    'desert_textures': 'assets.desert_textures',
    'centrifugal_pump': 'assets.centrifugal_pump',
}


class Ctx:
    def __init__(self, asset, quality):
        self.root = ROOT
        self.asset = asset
        self.quality = quality
        self.tex_dir = os.path.join(HERE, 'textures', asset)
        self.web_tex_dir = os.path.join(ROOT, 'public', 'assets', 'textures')
        self.blend_path = os.path.join(HERE, 'source', f'{asset}.blend')
        self.preview_dir = os.path.join(HERE, 'previews', asset)
        self.report_path = os.path.join(HERE, 'reports', f'{asset}.json')
        self.glb_path = os.path.join(ROOT, 'public', 'assets', 'models', f'{asset}.glb')


def parse():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('assets', nargs='*', default=list(ASSETS))
    ap.add_argument('--quality', default='high', choices=['high', 'low'])
    ap.add_argument('--no-previews', action='store_true')
    ap.add_argument('--no-ao', action='store_true')
    ap.add_argument('--no-draco', action='store_true')
    ap.add_argument('--no-ktx2', action='store_true', help='WebP only: smaller download, more GPU memory')
    return ap.parse_args(argv)


def build_one(asset, args):
    t0 = time.time()
    mod = importlib.import_module(ASSETS[asset])
    pipeline.reset_scene(mod.NAME)
    materials._cache.clear()
    ctx = Ctx(asset, args.quality)
    if hasattr(mod, 'build_custom'):
        mod.build_custom(ctx, args)
        return
    result = mod.build(ctx)

    if getattr(mod, 'TEXTURE_ONLY', False):
        os.makedirs(os.path.dirname(ctx.report_path), exist_ok=True)
        with open(ctx.report_path, 'w') as f:
            json.dump(result, f, indent=2, default=str)
        print(f'[build] {asset}: textures written in {time.time() - t0:.1f}s')
        return

    objects = result['objects']
    ground_size = result.get('ground_size', 60)
    ao = False if args.no_ao else pipeline.bake_vertex_ao(objects, ground_size=ground_size)
    # post-bake hook: derived meshes (e.g. LODs) inherit the baked AO vertex colours
    if result.get('post_bake'):
        objects = objects + list(result['post_bake'](objects))

    os.makedirs(os.path.dirname(ctx.blend_path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=ctx.blend_path, compress=True)
    pipeline.export_glb(ctx.glb_path, draco=False, ktx2=not args.no_ktx2)
    pipeline.optimize_glb(ctx.glb_path, ROOT, draco=not args.no_draco)

    previews = []
    if not args.no_previews:
        sand = T.desert_sand(512, 101)
        ground = materials.pbr('M_PreviewSand', {
            'color': T.to_blender_image('prev_sand_c', sand['color']),
            'orm': T.to_blender_image('prev_sand_orm', T.orm(sand), 'Non-Color'),
            'normal': T.to_blender_image('prev_sand_n', sand['normal'], 'Non-Color'),
        })
        previews = pipeline.render_previews(result['preview_shots'], ctx.preview_dir, result['preview_frame'], ground,
                                            ground_size=ground_size + 40)

    extra = dict(result.get('meta', {}))
    extra.update(vertex_ao_baked=ao, draco=not args.no_draco, ktx2=not args.no_ktx2, previews=[os.path.relpath(p, ROOT) for p in previews],
                 build_seconds=round(time.time() - t0, 1), blend=os.path.relpath(ctx.blend_path, ROOT))
    report = pipeline.write_report(ctx.report_path, objects, ctx.glb_path, extra)
    print(f"[build] {asset}: {report['triangles_total']} tris, {report['material_count']} materials, "
          f"{report['texture_count']} textures, {report['glb_mb']} MB, {report['build_seconds']}s")


def main():
    args = parse()
    for asset in args.assets:
        if asset not in ASSETS:
            raise SystemExit(f'Unknown asset "{asset}". Available: {", ".join(ASSETS)}')
        build_one(asset, args)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
