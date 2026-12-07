// Decode a CDP Page.captureScreenshot (or Runtime.evaluate data-URL) response file into a PNG.
// Usage: node docs/perf/decode-cdp-screenshot.mjs <cdp-response.json> <out.png>
import { readFileSync, writeFileSync } from 'node:fs';

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('usage: decode-cdp-screenshot.mjs <cdp-response.json> <out.png>');
  process.exit(1);
}
const raw = readFileSync(input, 'utf8');
const match = raw.match(/"data"\s*:\s*"([A-Za-z0-9+/=]+)"/) ?? raw.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/);
if (!match) {
  console.error('no base64 PNG payload found in', input);
  process.exit(1);
}
const buf = Buffer.from(match[1], 'base64');
writeFileSync(output, buf);
console.log(`${output}: ${buf.length} bytes`);
