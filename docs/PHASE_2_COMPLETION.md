# EcoOil Virtual Oilfield — Phase 2 Completion Report (Phase 2.2 Final Polish)

Status: **Phase 2 release candidate (RC1)**. Desktop-verified. **Physical Meta Quest testing is pending** —
Phase 2 is not marked accepted until the headset checklist below is confirmed by the project owner.

All site content is fictional (illustrative names, numbers and layout). No confidential operational data is used.

| Category | Meaning |
| --- | --- |
| **Completed** | Implemented in code and built (`npm run check` passes). |
| **Verified (desktop)** | Exercised in a desktop Chromium browser (local dev server and the HTTPS tunnel). |
| **Pending (headset)** | Needs a physical Meta Quest; not claimed as working until confirmed. |

---

## 1. Improvements in Phase 2.2

### Main entrance (highest visual priority) — completed, verified (desktop)
- **EcoOil facility monument** beside the gate: concrete plinth, clad wall, coping, two small floodlights, bilingual
  (English / Arabic) panel with the EcoOil roundel, "Virtual Oilfield", "Gathering Centre GC-1", a green notice band
  ("Authorised personnel only · Report to security") and the "Fictional simulation site · Illustrative data" disclaimer.
  Light weathering so it sits in the desert rather than looking new. Kuwait-inspired (bilingual, sand palette), not futuristic.
- **Security boom barrier** at the gate: concrete pad, yellow cabinet, red/white arm, rest post. Collision blocks the
  carriageway; pedestrians can pass beside it.
- Additional **barrier** on the east side of the apron; existing guard booth, bollards, cones, STOP / speed / PPE signs kept.
- Equipment beyond the gate (separators, tank farm, flare) is visible from the entrance and the VR arrival point.
- **Branding centralised** in `src/config/branding.js` (`BRAND` object: names EN/AR, facility, disclaimer, notice,
  colours). The monument, signs, page title and overlay all read from it.

### Starting view — completed, verified (desktop)
- **Desktop start** (`DESKTOP_START` in `src/environment/layout.js`): framed on the gate composition — EcoOil monument,
  booth, boom, road markings and signs in the foreground, tanks and flare behind. Less empty sand in the foreground.
  Orbit controls kept.
- **Optional first-person walk mode** on desktop (Walk button or **F**): drag to look, W A S D / arrows to move,
  Shift to hurry, eye height 1.65 m, follows terrain, uses the same collision blockers and walk disc as VR. Escape or F exits.
- **VR arrival point** unchanged (`SPAWN`, on the access road ~22 m before the gate, facing in); floor-level
  reference space (`local-floor`) requested; no forced camera motion. Screenshot 09 shows what is in view.
- **Reset view / return to entrance**: toolbar button or **R** (desktop: smooth 0.9 s ease back to the start view;
  walk mode: back to the entrance at eye level); **B** on the right Touch controller in VR (instant, keeps the
  user's head offset and yaw-aligns to the facility — no smooth camera motion in VR).

### Roads — completed, verified (desktop)
- Compacted caliche tint made slightly greyer/darker so the road reads against loose sand; graded edges now have a
  darker compacted margin and a pale loose-gravel windrow.
- Two short **internal GC-1 roads** (gate → process area / tank farm, and a spur to the control-room parking) so the
  gate leads somewhere logical. The site was not expanded.
- Three **blue directional signs** (bilingual, with arrows): at the main junction (GC-1 / Flare / Well pads), at the
  OC-1 turn, and inside the gate (Control room / Tank farm / Separators).
- Existing tyre tracks, entrance markings (STOP, centre dashes) and turning ruts kept.

### Visual QA — fixes applied only where a visible problem was found
| Issue found | Fix |
| --- | --- |
| Monument notice band: notice and disclaimer text overlapped | Narrower fit widths for both strings |
| Overhead power conductors looked like heavy black ribbons from the overview (1 px lines have constant weight) | Depth-based opacity fade in the line shader: full strength up close, ~30 % at overview range |
| Road edges merged with sand | Edge profile + tint (see Roads) |
| Flare view cropped the smoke plume | Camera retargeted |
| Entrance / road preset views framed sand or hid the sign behind the booth | Camera presets re-composed |
| Reset returned to the URL `?view=` preset instead of the entrance | Reset always returns to the entrance start view |

Checked with no change needed: pumpjack scale/foundations/flowlines, separator saddles, tank bunds and handrails,
pipe-rack supports, contact shadows, flame and smoke animation, sign readability at eye level, brightness/exposure.

### Audio — verified (desktop) where noted
- Procedural Web Audio only (no audio files; nothing to license). Created on the first user gesture (click / key /
  Enter VR), fades in from silence.
- Sources: wind bed (non-positional, follows the shared gust model), positional pumpjacks (synced to stroke),
  process hum, transformer hum, and **flare roar** (positional, ref distance 22 m, inverse roll-off, loudness follows flame size).
- Controls now live in the toolbar: **Sound on / Muted** toggle, master volume slider (persisted), **M** key, **Y** in VR.
- Verified on desktop: gesture start, on → muted → on via button and M key, slider, smooth gain ramps.
- Positional distance response is implemented with Three.js `PositionalAudio` (HRTF); audible balance in a headset is **pending**.

### Navigation, collision and comfort
- VR (unchanged from Phase 2.1, reviewed): left stick walk 2.5 m/s (stick-click 5 m/s), right stick smooth turn
  90°/s or 30° snap (right stick click toggles; `?turn=snap` starts in snap), eased velocity, floor-level tracking.
- Collision: lightweight 2D blockers (circles / oriented boxes) for tanks, vessels, buildings, booth, monument, boom,
  poles and equipment, with a walk-disc clamp. Shared by VR locomotion and desktop walk mode.
- Verified (desktop walk mode): walking straight down the access road stops at the boom arm (z ≈ −62.1 m); ground
  following keeps a constant eye height over the terrain.

### Presentation mode — completed, verified (desktop)
- New overlay (`src/ui/overlay.js`): compact EcoOil brand card (top-left) and one bottom toolbar:
  **Enter VR** · month ‹ Jan 2026 › · Walk · Reset view · Sound · Help · Stats.
- **Diagnostics hidden by default**; Stats button, **`** key or **X** in VR toggles them; `?stats` / `?dev` shows them at load.
- Developer text removed; a short help card (H) and a one-time hint toast that fades after a few seconds.
- **Enter VR**: elegant button when `immersive-vr` is supported; otherwise a friendly note instead of a disabled button:
  "VR on Meta Quest" (no headset) or "VR needs a secure (HTTPS) link" (non-secure origin).
- No dashboards or info panels were added (the existing Phase 2 info station is unchanged).
- `?ui=0` hides the overlay for clean captures.

### Performance — completed, measured on desktop
- **Cached shadow map**: `shadowMap.autoUpdate = false`. The shadow pass now re-renders only when needed:
  - the sun frustum re-centres (hysteresis: viewer moves > 15 % of the shadow extent),
  - every 2nd frame while pumpjacks are animating nearby (NEAR LOD class),
  - every 6th frame when only windsocks are in range,
  - immediately on month change, quality-level change, and VR session start / end.
- Separate desktop / Quest profiles kept (table in §4). No dependency upgrades.

---

## 2. Files

New
- `src/config/branding.js` — single branding config
- `src/ui/overlay.js` — presentation overlay, Enter VR / compatibility note, help, toast
- `src/core/desktopWalk.js` — optional desktop first-person mode
- `docs/PHASE_2_COMPLETION.md`, `docs/screenshots/phase2.2/*.jpg`

Modified
- `src/main.js` — overlay wiring, view presets, reset (desktop/walk/VR B button), walk mode, shadow scheduling, `ecoOil.measurePasses()`
- `src/core/quality.js` — sun frustum hysteresis + dirty flag, cache invalidation from adaptive quality
- `src/oilfield/entrance.js` — EcoOil monument, boom barrier
- `src/oilfield/sitePlan.js` — internal roads, monument/boom placement, barrier, directional signs, branding
- `src/oilfield/signs.js` — larger sign atlas, blue directional sign style with arrows
- `src/oilfield/index.js` — monument contact shadow, `animatedCasters()` for shadow scheduling
- `src/oilfield/power.js` — distance fade for conductors
- `src/environment/terrain.js` — road tint and graded edge profile
- `src/environment/layout.js` — desktop start composition
- `src/audio/ambience.js` — controls can mount inside the toolbar
- `src/diagnostics.js` — hidden by default, `setVisible()`
- `index.html` — title, removed developer hint text

Assets
- **No new external assets.** No downloads, no paid assets. Monument face and direction signs are procedural canvas
  textures; all 3D additions reuse the existing KTX2 kit materials (M_Cladding, M_PaintYellow, M_PaintRed, …).
- No GLB or Blender source changed in Phase 2.2, so Blender was not needed. Blender sources from earlier phases are untouched.

---

## 3. Screenshots

All at 1280×720, adaptive quality off, month Jan 2026, desktop profile (09 uses the VR profile). `docs/screenshots/phase2.2/`:

| # | View | File |
| --- | --- | --- |
| 1 | Main entrance | [01-entrance.jpg](screenshots/phase2.2/01-entrance.jpg) |
| 2 | Initial desktop view | [02-desktop-start.jpg](screenshots/phase2.2/02-desktop-start.jpg) |
| 3 | Eye level near a pumpjack | [03-pumpjack-eye-level.jpg](screenshots/phase2.2/03-pumpjack-eye-level.jpg) |
| 4 | Flare | [04-flare.jpg](screenshots/phase2.2/04-flare.jpg) |
| 5 | Tanks and separators | [05-tanks-separators.jpg](screenshots/phase2.2/05-tanks-separators.jpg) |
| 6 | Access road | [06-access-road.jpg](screenshots/phase2.2/06-access-road.jpg) |
| 7 | Overview | [07-overview.jpg](screenshots/phase2.2/07-overview.jpg) |
| 8 | Clean presentation mode | [08-presentation-mode.jpg](screenshots/phase2.2/08-presentation-mode.jpg) |
| 9 | VR arrival view (desktop render, VR profile) | [09-vr-arrival-view.jpg](screenshots/phase2.2/09-vr-arrival-view.jpg) |
| — | **Before** (Phase 2.1 checkpoint, start view with old UI) | [before-phase2.1-start-view.jpg](screenshots/phase2.2/before-phase2.1-start-view.jpg) |

Reproduce any view: `http://127.0.0.1:5174/?adaptive=0&ui=0&view=<entrance|default|pumpjack|flare|tanks|road|overview|spawn|gc>`.

---

## 4. Performance

### Method
Old = `checkpoint/phase2.2-start` (Phase 2.1 code) served from a temporary worktree; new = this RC. Same machine,
same browser, viewport emulated at exactly 1280×720, `?adaptive=0` (fixed quality), month 0, each view loaded fresh
from its URL. Draw calls / triangles read from `renderer.info` per render pass (main pass and shadow pass separately).
"Avg / frame" = main + shadow × shadow-refresh rate.

### Results (desktop profile, 2048 shadow map)
| View | Old main | Old shadow (every frame) | **Old per frame** | New main | New shadow | Shadow refresh | **New avg / frame** | Change (calls) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Phase 2.1 start view | 114 / 450k | 61 / 223k | **175 / 673k** | 115 / 451k | 61 / 224k | 50 % (1 pumpjack near) | **146 / 563k** | −17 % |
| GC-1 | 121 / 485k | 80 / 265k | **201 / 750k** | 116 / 485k | 80 / 266k | 50 % | **156 / 618k** | −22 % |
| Overview | 146 / 589k | 103 / 374k | **249 / 963k** | 147 / 591k | 103 / 375k | 50 % | **199 / 779k** | −20 % |
| Flare | 50 / 303k | 26 / 108k | **76 / 411k** | 50 / 303k | 26 / 108k | 17 % (windsock) | **54 / 321k** | −29 % |

(draw calls / triangles). The new desktop start view: main 120 / 506k + shadow 60 / 224k at 17 % → **130 / 543k** avg.
Tanks: 99 / 545k avg. Pumpjack eye level: 162 / 634k avg. With no animated casters in range the shadow pass runs
only when the viewer moves far enough to re-centre the frustum (≈ 0 % while standing still).

### VR profile (simulated on desktop with `?quality=vr`, arrival view, 1024 shadow map)
| | Main | Shadow | Avg / frame |
| --- | --- | --- | --- |
| Old | 109 / 395k | 58 / 170k every frame | **167 / 565k** |
| New | 107 / 394k | 58 / 171k on 17 % of frames | **117 / 422k (−30 % calls)** |

In a headset the main pass renders two views while the shadow pass is shared, so the absolute saving per frame is the
skipped shadow pass. **These are desktop measurements. Meta Quest frame rate and GPU time have not been measured
on a physical headset.**

### Profiles
| Setting | Desktop | Quest (vr profile) |
| --- | --- | --- |
| Pixel ratio cap | 2 | 1 (WebXR framebuffer) |
| Framebuffer scale | — | Quest 3: 1.2, Quest 2: 1.0 (`?fb=` override) |
| Shadow map | 2048, extent 55 m | 1024, extent 38 m |
| Shadow refresh | cached; 2nd frame with near pumpjacks, 6th with windsocks only | same |
| Detail-layer distance | 340 m | 150 m |
| Pumpjack LOD switch | 120 m | 70 m |
| Ground clutter (pebbles / shrubs) | 2600 / 1500, shrub shadows on | 1500 / 800, shrub shadows off |
| Adaptive quality | 4 levels, pixel ratio | 4 levels, fixed foveation 0.6 → 1.0 |

---

## 5. Technical acceptance (desktop)

| Check | Result |
| --- | --- |
| `npm run check` (ESLint + Vite production build) | Pass (pre-existing > 500 kB chunk warning only) |
| Startup and loading status (progress, "Preparing oilfield…", stall warning) | Verified |
| Animations (pumpjacks, flare, smoke, windsocks) | Verified visually |
| Month switching (toolbar ‹ ›, ← → keys) | Verified (label "Feb 2026", shadows refreshed) |
| Desktop orbit navigation | Verified |
| Desktop walk mode, collision with boom arm | Verified |
| Reset view (button, R) | Verified (returns to entrance start view) |
| Diagnostics toggle (Stats button, `) | Verified (hidden by default) |
| Help card (H / Escape) | Verified |
| Audio gesture start, mute, volume | Verified |
| WebXR detection: no immersive-vr → friendly note | Verified ("VR on Meta Quest") |
| HTTPS tunnel serves the new build, secure context | Verified |
| Adaptive quality / shadow cache invalidation | Code-reviewed; quality changes call `sun.invalidate()` |
| VR session logic, controllers, B reset, X/Y buttons | Code-reviewed only — **pending headset** |

---

## 6. Limitations and remaining issues
- Not tested in a headset in this phase: VR session, controller mapping (B = right controller `buttons[5]`), comfort,
  audio balance, sign legibility at Quest resolution, frame rate.
- While pumpjacks are near, their shadows update every 2nd frame; at 72–90 Hz this should be invisible, but confirm on Quest.
- The Cursor embedded browser occasionally stalls decoding (Draco/KTX2 workers) in a long-lived tab; a fresh tab
  works. A "taking unusually long — try reloading" message appears after 20 s. Not seen in normal browsers.
- The Cloudflare quick-tunnel URL is temporary and changes if the tunnel restarts.
- Production bundle has one > 500 kB chunk (Three.js + app); acceptable for Phase 2.

---

## 7. Physical headset checklist (owner to confirm)
1. Open the tunnel URL in Meta Quest Browser; page loads, loading status reaches the scene.
2. **Enter VR** button shown (not the compatibility note); session starts at floor level, standing on the road.
3. Entrance, EcoOil monument, booth, boom, tanks and flare visible without turning.
4. Left stick walks smoothly; stick-click hurries; no judder.
5. Right stick smooth turn; right stick click switches to 30° snap and back.
6. Walk into the boom arm, booth, a tank and a pumpjack base — you are stopped, not pushed through.
7. **B** returns to the entrance instantly; **X** shows/hides diagnostics; **Y** toggles sound.
8. Trigger / grip change month; panel and shadows update.
9. Sound: wind audible, pumpjack and flare sounds grow louder as you approach and pan correctly.
10. Signs readable at 3–5 m (monument, STOP, PPE, blue directional signs).
11. With diagnostics on, note FPS at the arrival point, at GC-1 and next to a pumpjack (Quest 2 / Quest 3).
12. No discomfort from shadows flickering, horizon swimming or sudden camera moves.

---

## 8. Phase 3 recommendations (not implemented — awaiting approval)
- Interactive equipment info panels (tap a pumpjack / tank for fictional specs and status).
- Guided tour with waypoints and narration; teleport locomotion as an alternative comfort option.
- Time-of-day / dust events; night lighting using the existing floodlight positions.
- Optional hand tracking for menu interaction.
- Code-split Three.js and the oilfield builder to shorten first load on Quest.

---

## 9. Checkpoints and restore
- Previous working checkpoint (before Phase 2.2): branch **`checkpoint/phase2.2-start`** (= commit `99d6ee9`, pushed to `origin/main`).
- This release candidate: local commit on `main`, plus branch **`checkpoint/phase2-rc1`** and tag **`phase2-rc1`**.
  **Not pushed** to any remote.

Restore the pre-Phase-2.2 state:
```sh
git switch -c restore-phase2.1 checkpoint/phase2.2-start   # inspect safely on a new branch
# or reset main back (discards the RC commit on main; the RC stays on checkpoint/phase2-rc1):
git switch main && git reset --hard checkpoint/phase2.2-start
```
Return to the RC: `git switch main && git reset --hard phase2-rc1`.
