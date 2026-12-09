# EcoOil performance / leak harnesses

Harness scripts live under `docs/perf/` (and mirrored copies under `docs/perf/harness/` for isolation from the Vite `public/` tree).

They are **not** part of the normal competition presentation or production distribution. Vite copies everything in `public/` into `dist/`; leaving harnesses there would ship them with every preview build.

## Reproducible measurement

1. Copy the needed harness into `public/` for the measurement session only:

```bash
cp docs/perf/phase6-perf-harness.js public/
cp docs/perf/phase6-leak-harness.js public/
```

2. Start preview (`npm run preview` or `npm run dev`) and open `/phase6-perf-harness.js` or `/phase6-leak-harness.js` from the browser console / automation as documented in the Phase completion reports.

3. Remove the temporary public copies before packaging or presenting:

```bash
rm -f public/phase*-perf-harness.js public/phase*-leak-harness.js
```

Canonical sources remain in `docs/perf/`.
