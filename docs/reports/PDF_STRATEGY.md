# Virtual Pre-Job Assessment Report — PDF strategy

## Selected approach (Phase 7)

**HTML snapshot preview + client-side PDF via lazy-loaded `jspdf` (+ optional `html2canvas` for chart/image pages where needed).**

### Why

- Local execution only — no backend, no external PDF service, no data transfer.
- Fits Vite: dynamic `import('jspdf')` keeps the library out of the initial 3D exploration bundle.
- Predictable A4 layout from a frozen report snapshot (same data for preview and export).
- Selectable text for tabular/sections rendered as PDF text where practical; charts/images as embedded bitmaps from captured evidence.

### Trade-offs

| Approach | Pros | Cons |
| --- | --- | --- |
| jspdf text/table layout | Small, deterministic, selectable text | Charts need separate canvas rasterization |
| html2canvas → jspdf | WYSIWYG from HTML preview | Heavier; text becomes bitmap unless mixed |
| Browser `window.print()` | Zero deps | Unreliable headless/export; weaker revision filenames |
| Server Puppeteer | Perfect layout | Out of scope — requires system/backend approval |

Phase 7 uses structured jspdf section writers fed by an immutable `ReportSnapshot`, with HTML preview sharing the same snapshot serializers. Chart images come from evidence already captured (or generated once at snapshot time into bounded PNG data URLs), not from live WebGL.

### Non-goals

- Electronic signing / certification
- Server-side rendering
- Shipping PDF libraries in the cold-start 3D bundle
