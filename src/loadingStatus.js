import * as THREE from 'three';

/**
 * Loading / error feedback while the oilfield kit downloads. Without it the
 * scene shows bare desert until the facility appears. Desktop: centred DOM
 * banner. VR: a panel floating in front of the arrival point, so it is visible
 * from the moment the headset session starts.
 */
export function createLoadingStatus(scene, { position, lookAt }) {
  const dom = document.createElement('div');
  dom.id = 'loading-status';
  Object.assign(dom.style, {
    position: 'fixed', left: '50%', top: '42%', transform: 'translate(-50%, -50%)', zIndex: 20,
    padding: '14px 22px', borderRadius: '8px', background: 'rgba(8,12,20,0.8)', color: '#e6edf3',
    font: '600 16px/1.4 system-ui, sans-serif', textAlign: 'center', pointerEvents: 'none', whiteSpace: 'pre-line',
  });
  document.body.appendChild(dom);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.6),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, fog: false, toneMapped: false })
  );
  panel.renderOrder = 998;
  panel.position.copy(position);
  panel.lookAt(lookAt);
  scene.add(panel);

  function show(title, detail, error = false) {
    dom.textContent = detail ? `${title}\n${detail}` : title;
    dom.style.color = error ? '#ff9b93' : '#e6edf3';
    g.clearRect(0, 0, 1024, 256);
    g.fillStyle = 'rgba(8,12,20,0.85)';
    g.fillRect(0, 0, 1024, 256);
    g.fillStyle = error ? '#ff9b93' : '#e6edf3';
    g.textAlign = 'center';
    g.font = 'bold 64px system-ui, sans-serif';
    g.fillText(title, 512, 105);
    if (detail) {
      g.font = '40px system-ui, sans-serif';
      g.fillStyle = '#9fb0c0';
      g.fillText(detail.length > 52 ? `${detail.slice(0, 51)}…` : detail, 512, 185);
    }
    tex.needsUpdate = true;
  }

  show('Loading oilfield…', 'Downloading 3D equipment');

  let stallTimer = 0;
  const STALL_MS = 20000;

  return {
    progress(loaded, total) {
      if (total && loaded >= total) {
        show('Preparing oilfield…', 'Decoding 3D equipment');
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => show('Still preparing the oilfield…', 'Taking unusually long. Try reloading the page.', true), STALL_MS);
        return;
      }
      const mb = (loaded / 1048576).toFixed(1);
      const pct = total ? ` (${Math.round((loaded / total) * 100)}%)` : '';
      show('Loading oilfield…', `${mb} MB${pct}`);
    },
    building() {
      clearTimeout(stallTimer);
      show('Building oilfield…', 'Placing equipment');
    },
    done() {
      clearTimeout(stallTimer);
      dom.remove();
      scene.remove(panel);
      panel.geometry.dispose();
      panel.material.dispose();
      tex.dispose();
    },
    error(message) {
      clearTimeout(stallTimer);
      show('Oilfield failed to load', message, true);
    },
  };
}
