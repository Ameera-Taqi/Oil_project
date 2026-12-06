# Blender asset pipeline

Procedural, headless generation of oilfield assets. No manual Blender work is needed.

## Run

```bash
npm run assets            # every asset
npm run assets:pumpjack   # standalone pumpjack (preview / kinematics)
npm run assets:kit        # full oilfield kit (pumpjack + tanks, pipes props, vehicles…)
npm run assets:textures   # ground textures for the web scene
npm run assets:validate   # glTF validator + inspector on the oilfield kit GLB
```

Extra flags (after `--`): `--quality low` (512 px paint textures), `--no-previews`, `--no-ao`, `--no-draco`,
`--no-ktx2` (WebP only: about 2 MB download instead of 9 MB, but about 6x more GPU texture memory).
Blender is located automatically at `/Applications/Blender.app`; override with `BLENDER_BIN=/path/to/Blender`.

## Layout

| Path | Contents |
| --- | --- |
| `build.py` | CLI entry point, runs inside Blender (`blender -b -P build.py -- <asset>`) |
| `lib/textures.py` | NumPy generators for seamless PBR maps (paint, steel, concrete, sand, gravel) |
| `lib/materials.py` | Shared glTF-compatible material library (one palette for all equipment) |
| `lib/geo.py` | I-beams, channels, angle iron, tubes, extruded profiles, bevels, box UVs, merging |
| `lib/pipeline.py` | AO bake to vertex colours, `.blend` save, GLB export, previews, reports |
| `assets/*.py` | One module per asset, exposing `NAME` and `build(ctx)` |
| `source/*.blend` | Editable Blender sources (generated) |
| `previews/<asset>/` | Multi-angle EEVEE renders for review |
| `reports/<asset>.json` | Triangles, materials, textures, GLB size, kinematics |
| `textures/<asset>/` | Generated texture sources (git-ignored, rebuilt on demand) |

Runtime output goes to `public/assets/models/<asset>.glb` (Draco geometry, KTX2 textures with WebP fallback)
and `public/assets/textures/` (ground JPEGs).

## Conventions

- Units are metres, Z up in Blender (exported Y up). Origin is at ground level.
- Merge parts per animated group, so each group is one node with one primitive per material.
- All equipment draws from `industrial_library()` so materials and textures stay shared.
- Animations are baked keyframes on node transforms, exported as one looping clip named after the scene.
- Materials are single-sided. Every generated face is normal-corrected before export.
- Distance LODs are derived after the AO bake (`post_bake` hook in `build.py`): the kit adds `PJL_<group>`
  children (Decimate, ratio `PUMPJACK_LOD_RATIO`) that follow the pumpjack animation; the runtime swaps them in by distance.

## Adding an asset

1. Create `assets/<name>.py` with `NAME` and `build(ctx)` returning
   `dict(objects=[...], preview_shots=[...], preview_frame=int, meta={...})`.
2. Register it in `ASSETS` in `build.py`.
3. Add an entry to `src/assets/registry.js` and load it with `loadAsset('<name>', renderer)`.

## Hybrid strategy (third-party assets)

The web loader handles procedural and third-party GLBs the same way. It supports
Draco, Meshopt (gltfpack) and KTX2/Basis textures. Each registry entry records
its `source` and `license`.

Recommended sources for future hero assets. Nothing has been downloaded or purchased:

| Source | Licence notes |
| --- | --- |
| [Poly Haven](https://polyhaven.com) (HDRIs, rocks, ground scans) | CC0, so no attribution is required and commercial use is fine |
| [ambientCG](https://ambientcg.com) (PBR materials) | CC0 |
| [Sketchfab](https://sketchfab.com) (industrial models) | Per model: CC-BY needs visible credit, CC-BY-NC forbids commercial use, and "Standard"/"Editorial" store licences are paid and restricted |
| [Fab](https://www.fab.com) / [TurboSquid](https://www.turbosquid.com) / [CGTrader](https://www.cgtrader.com) | Paid royalty-free licences. Check that real-time/web redistribution is allowed, because GLBs are downloadable by viewers |

Before using a third-party model:
- Keep its licence file in `public/assets/third-party/<id>/`.
- Convert it to metres (`unitScale`).
- Run `gltf-transform optimize --compress meshopt --texture-compress webp`, keeping the Quest budget below.

## Quest budget (whole scene)

The target is below about 200 draw calls, 500k triangles, and roughly 80 MB of texture memory, with a single shadow-casting light.
The oilfield kit alone is ~5.1 MB (Draco + KTX2), ~81k tris, 14 materials.
