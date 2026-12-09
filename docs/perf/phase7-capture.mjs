/**
 * Phase 7 desktop screenshot capture via headless Chrome + CDP.
 * Usage: node docs/perf/phase7-capture.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'docs/screenshots/phase7');
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const base = 'http://127.0.0.1:5173/?adaptive=0&stats&asset=P-101&sensors=1&speed=5&scenario=B';
const port = 9229;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (error) { reject(error); }
      });
    }).on('error', reject);
  });
}

async function cdp(wsUrl, method, params = {}) {
  const { default: WebSocket } = await import('ws').catch(() => ({ default: null }));
  if (!WebSocket) throw new Error('ws package required for CDP capture');
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const id = 1;
    ws.on('open', () => ws.send(JSON.stringify({ id, method, params })));
    ws.on('message', raw => {
      const msg = JSON.parse(String(raw));
      if (msg.id === id) {
        ws.close();
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
    ws.on('error', reject);
  });
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const child = spawn(chrome, [
    `--remote-debugging-port=${port}`,
    '--headless=new',
    '--disable-gpu',
    '--window-size=1440,900',
    `${base}&panel=planning`,
  ], { stdio: 'ignore' });

  try {
    let version;
    for (let i = 0; i < 40; i++) {
      try { version = await getJson(`http://127.0.0.1:${port}/json/version`); break; }
      catch { await new Promise(r => setTimeout(r, 250)); }
    }
    if (!version) throw new Error('Chrome debugging port did not open');
    const targets = await getJson(`http://127.0.0.1:${port}/json/list`);
    const page = targets.find(t => t.type === 'page') || targets[0];
    const wsUrl = page.webSocketDebuggerUrl;

    // Prefer puppeteer-free: use chrome --screenshot for a single frame after delay via evaluate timing.
    await new Promise(r => setTimeout(r, 12000));
    const shot = await cdp(wsUrl, 'Page.captureScreenshot', { format: 'png' }).catch(() => null);
    if (shot?.data) {
      await writeFile(path.join(outDir, '02_planning_overview.png'), Buffer.from(shot.data, 'base64'));
      console.log('wrote 02_planning_overview.png');
    } else {
      console.warn('CDP screenshot unavailable; writing limitation note');
      await writeFile(path.join(outDir, 'CAPTURE_LIMITATION.md'),
        'Headless CDP screenshot path could not capture painted frames in this environment. Desktop captures require a visible browser window or a successful headless WebGL paint.\n');
    }
  } finally {
    child.kill('SIGKILL');
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
