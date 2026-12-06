import * as THREE from 'three';

/**
 * WebXR diagnostics: FPS, frame time, draw calls, triangles, XR session state and
 * asset stats. Desktop: DOM overlay. VR: wrist panel on the left controller grip,
 * toggled with the X button (left controller, gamepad button 4).
 */
export function createDiagnostics(renderer, { visible = false } = {}) {
  const dom = document.createElement('pre');
  dom.id = 'diagnostics';
  dom.classList.toggle('show', visible);
  Object.assign(dom.style, {
    position: 'fixed', top: '12px', right: '12px', margin: 0, padding: '8px 10px',
    background: 'rgba(8,12,20,0.72)', color: '#d6e2ee', font: '12px/1.45 ui-monospace, Menlo, monospace',
    borderRadius: '6px', pointerEvents: 'none', whiteSpace: 'pre',
  });
  document.body.appendChild(dom);

  const W = 512;
  const H = 384;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.12),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, fog: false, toneMapped: false })
  );
  panel.renderOrder = 999;
  panel.position.set(0, 0.06, 0.02);
  panel.rotation.x = -0.9;
  panel.visible = visible;
  const setVisible = (v) => {
    panel.visible = v;
    dom.classList.toggle('show', v);
  };

  const info = { asset: null, framebufferScale: '-', extra: {} };
  let frames = 0;
  let acc = 0;
  let worst = 0;
  let fps = 0;
  let frameMs = 0;
  let worstMs = 0;
  let lastButton = false;

  function lines() {
    const r = renderer.info.render;
    const xr = renderer.xr;
    const session = xr.getSession();
    const out = [
      `FPS ${fps.toFixed(0).padStart(3)}  frame ${frameMs.toFixed(1)} ms  worst ${worstMs.toFixed(1)} ms`,
      `draw calls ${r.calls}  triangles ${(r.triangles / 1000).toFixed(1)}k`,
      `geometries ${renderer.info.memory.geometries}  textures ${renderer.info.memory.textures}`,
      `mode ${session ? 'immersive-vr' : 'desktop'}  fb scale ${info.framebufferScale}  foveation ${session ? xr.getFoveation() : '-'}`,
    ];
    if (session) {
      const fr = session.frameRate ? `${session.frameRate} Hz` : 'n/a';
      out.push(`display ${fr}  inputs ${session.inputSources.length}`);
    }
    if (info.asset) {
      const a = info.asset;
      out.push(`pumpjack ${(a.triangles / 1000).toFixed(1)}k tris  ${a.meshes} meshes  ${a.materials} mats  ${a.textures} tex`);
    }
    for (const [k, v] of Object.entries(info.extra)) out.push(`${k} ${v}`);
    return out;
  }

  // the wrist panel only has room for the lines that matter while testing in the headset
  const VR_LINES = /^(draw calls|mode|display|passes|quality|pumpjacks|audio|status|error)/;

  function draw(text) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(8,12,20,0.82)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = fps >= 68 ? '#7ee787' : fps >= 55 ? '#f2cc60' : '#ff7b72';
    ctx.font = 'bold 30px monospace';
    ctx.fillText(`${fps.toFixed(0)} FPS  ${frameMs.toFixed(1)} ms  worst ${worstMs.toFixed(0)}`, 16, 40);
    ctx.fillStyle = '#d6e2ee';
    ctx.font = '18px monospace';
    text.slice(1).filter((l) => VR_LINES.test(l)).slice(0, 10)
      .forEach((l, i) => ctx.fillText(l.length > 46 ? `${l.slice(0, 45)}…` : l, 16, 76 + i * 28));
    ctx.fillStyle = '#7d8590';
    ctx.fillText('X stats · Y sound · B entrance · R-click turn', 16, H - 14);
    tex.needsUpdate = true;
  }

  return {
    panel,
    info,
    get visible() {
      return panel.visible;
    },
    setVisible,
    attachTo(grip) {
      grip.add(panel);
    },
    update(dt) {
      frames++;
      acc += dt;
      worst = Math.max(worst, dt);
      const session = renderer.xr.getSession();
      if (session) {
        for (const src of session.inputSources) {
          if (src.handedness !== 'left' || !src.gamepad) continue;
          const pressed = !!src.gamepad.buttons[4]?.pressed;
          if (pressed && !lastButton) setVisible(!panel.visible);
          lastButton = pressed;
        }
      }
      if (acc < 0.5) return;
      fps = frames / acc;
      frameMs = (acc / frames) * 1000;
      worstMs = worst * 1000;
      frames = 0;
      acc = 0;
      worst = 0;
      const text = lines();
      dom.textContent = text.join('\n');
      if (session && panel.visible) draw(text);
    },
  };
}
