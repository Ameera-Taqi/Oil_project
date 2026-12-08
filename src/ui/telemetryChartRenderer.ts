/**
 * Canvas 2D telemetry chart shared by the desktop dashboard and the VR panel texture.
 *
 * Draws only what the series contains: line segments break at every non-valid point, gaps are
 * shaded and labelled (NO DATA / DISCONNECTED / INVALID), and nothing is interpolated across them.
 * The illustrative reference band is drawn for context only and is labelled as such.
 */

import type { ConditionSeverity } from '../domain/condition';
import type { OperatingRange, TelemetryAvailability } from '../domain/telemetry';
import type { SeriesPoint, TelemetrySeries } from '../services/telemetryDerivation';
import { THRESHOLD_LINE_COLOR } from './conditionFormat';
import { AVAILABILITY_STYLE, formatClock, formatValue } from './telemetryFormat';

export interface ChartRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ChartThresholdLine {
  readonly value: number;
  readonly severity: 'MONITOR' | 'INSPECTION_REQUIRED' | 'CRITICAL';
  readonly label: string;
}

export interface ChartAlertMarker {
  readonly atMs: number;
  readonly kind: 'activated' | 'resolved' | 'evidence';
  readonly severity: ConditionSeverity;
  readonly label: string;
}

export interface ChartOptions {
  readonly decimals: number;
  readonly range: OperatingRange | null;
  readonly availability: TelemetryAvailability;
  /** Font size in canvas px; VR uses larger sizes. */
  readonly fontPx: number;
  readonly notice: string | null;
  readonly hoverX?: number | null;
  readonly background?: string;
  /** Illustrative monitoring limit lines (not drawn when empty). */
  readonly thresholds?: ReadonlyArray<ChartThresholdLine>;
  /** Alert activation / recovery / evidence timestamps within the chart window. */
  readonly markers?: ReadonlyArray<ChartAlertMarker>;
  /** Shown in the plot corner when thresholds are drawn. */
  readonly configVersion?: string | null;
}

export interface ChartLayout {
  readonly plot: ChartRect;
  readonly t0: number;
  readonly t1: number;
  readonly vMin: number;
  readonly vMax: number;
}

const GAP_STYLE: Record<Exclude<SeriesPoint['status'], 'valid'>, { fill: string; label: string }> = {
  missing: { fill: 'rgba(107,118,130,0.20)', label: 'NO DATA' },
  disconnected: { fill: 'rgba(125,138,153,0.28)', label: 'DISCONNECTED' },
  invalid: { fill: 'rgba(180,140,240,0.20)', label: 'INVALID' },
};

export function computeChartLayout(
  rect: ChartRect,
  series: TelemetrySeries,
  range: OperatingRange | null,
  fontPx: number,
  thresholds?: ReadonlyArray<ChartThresholdLine>
): ChartLayout {
  const left = Math.round(fontPx * 4.2);
  const bottom = Math.round(fontPx * 2.9);
  const top = Math.round(fontPx * 0.9);
  const right = Math.round(fontPx * 0.8);
  const plot = { x: rect.x + left, y: rect.y + top, w: Math.max(10, rect.w - left - right), h: Math.max(10, rect.h - top - bottom) };
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const p of series.points) {
    if (p.status !== 'valid' || p.value === null) continue;
    if (p.value < lo) lo = p.value;
    if (p.value > hi) hi = p.value;
  }
  if (range) {
    lo = Math.min(lo, range.low);
    hi = Math.max(hi, range.high);
  }
  if (thresholds) for (const th of thresholds) {
    lo = Math.min(lo, th.value);
    hi = Math.max(hi, th.value);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  const span = Math.max(hi - lo, Math.abs(hi) * 0.02, 1e-3);
  return { plot, t0: series.windowStartMs, t1: series.windowEndMs, vMin: lo - span * 0.08, vMax: hi + span * 0.08 };
}

const xOf = (l: ChartLayout, t: number): number => l.plot.x + ((t - l.t0) / Math.max(1, l.t1 - l.t0)) * l.plot.w;
const yOf = (l: ChartLayout, v: number): number => l.plot.y + l.plot.h - ((v - l.vMin) / (l.vMax - l.vMin)) * l.plot.h;

export function nearestPoint(series: TelemetrySeries, layout: ChartLayout, x: number): SeriesPoint | null {
  if (x < layout.plot.x - 4 || x > layout.plot.x + layout.plot.w + 4 || series.points.length === 0) return null;
  const t = layout.t0 + ((x - layout.plot.x) / layout.plot.w) * (layout.t1 - layout.t0);
  let best: SeriesPoint | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const p of series.points) {
    const d = Math.abs(p.t - t);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function hatch(ctx: CanvasRenderingContext2D, r: ChartRect, color: string, step: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = -r.h; k < r.w; k += step) {
    ctx.moveTo(r.x + k, r.y + r.h);
    ctx.lineTo(r.x + k + r.h, r.y);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawTelemetryChart(
  ctx: CanvasRenderingContext2D,
  rect: ChartRect,
  series: TelemetrySeries,
  o: ChartOptions
): ChartLayout {
  const l = computeChartLayout(rect, series, o.range, o.fontPx, o.thresholds);
  const { plot } = l;
  const f = o.fontPx;
  const res = series.resolutionMs;
  const lineColor = AVAILABILITY_STYLE.available.color;

  ctx.save();
  ctx.fillStyle = o.background ?? 'rgba(8,14,20,0.72)';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.font = `500 ${f}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';

  // Illustrative monitoring threshold lines (drawn under the series).
  if (o.thresholds && o.thresholds.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, plot.y, plot.w, plot.h);
    ctx.clip();
    for (const th of o.thresholds) {
      const y = yOf(l, th.value);
      ctx.strokeStyle = THRESHOLD_LINE_COLOR[th.severity];
      ctx.lineWidth = Math.max(1, f * 0.1);
      ctx.setLineDash([f * 0.55, f * 0.35]);
      ctx.beginPath();
      ctx.moveTo(plot.x, y);
      ctx.lineTo(plot.x + plot.w, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = THRESHOLD_LINE_COLOR[th.severity];
      ctx.font = `600 ${Math.round(f * 0.72)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(th.label, plot.x + plot.w - 3, y - 2);
    }
    ctx.restore();
    ctx.font = `500 ${f}px Inter, system-ui, sans-serif`;
  }

  // Illustrative reference band.
  if (o.range) {
    const yHi = yOf(l, o.range.high);
    const yLo = yOf(l, o.range.low);
    ctx.fillStyle = 'rgba(150,170,190,0.10)';
    ctx.fillRect(plot.x, yHi, plot.w, yLo - yHi);
    ctx.setLineDash([f * 0.4, f * 0.35]);
    ctx.strokeStyle = 'rgba(170,185,200,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x, yHi);
    ctx.lineTo(plot.x + plot.w, yHi);
    ctx.moveTo(plot.x, yLo);
    ctx.lineTo(plot.x + plot.w, yLo);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(185,198,210,0.75)';
    ctx.font = `500 ${Math.round(f * 0.78)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('Illustrative ref. range', plot.x + 4, yHi + f * 0.6);
    ctx.font = `500 ${f}px Inter, system-ui, sans-serif`;
  }

  // Grid and axis labels.
  ctx.strokeStyle = 'rgba(160,180,200,0.12)';
  ctx.lineWidth = 1;
  ctx.fillStyle = 'rgba(200,214,226,0.78)';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 3; i++) {
    const v = l.vMin + ((l.vMax - l.vMin) * i) / 3;
    const y = yOf(l, v);
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
    ctx.stroke();
    ctx.fillText(formatValue(v, Math.min(o.decimals, 2)), plot.x - f * 0.35, y);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= 4; i++) {
    const t = l.t0 + ((l.t1 - l.t0) * i) / 4;
    const x = xOf(l, t);
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
    ctx.stroke();
    ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
    ctx.fillText(formatClock(t, false), x, plot.y + plot.h + f * 0.3);
  }

  // Gaps: contiguous runs of non-valid points, shaded and labelled.
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x, plot.y, plot.w, plot.h);
  ctx.clip();
  const pts = series.points;
  let i = 0;
  while (i < pts.length) {
    const p = pts[i]!;
    if (p.status === 'valid') {
      i++;
      continue;
    }
    const kind = p.status;
    let j = i;
    while (j + 1 < pts.length && pts[j + 1]!.status === kind) j++;
    const x0 = xOf(l, p.t - res / 2);
    const x1 = xOf(l, pts[j]!.t + res / 2);
    const r = { x: x0, y: plot.y, w: Math.max(1, x1 - x0), h: plot.h };
    const style = GAP_STYLE[kind];
    ctx.fillStyle = style.fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    if (kind === 'disconnected') hatch(ctx, r, 'rgba(160,172,186,0.35)', Math.max(6, f * 0.6));
    if (r.w > ctx.measureText(style.label).width + 8) {
      ctx.fillStyle = 'rgba(214,224,234,0.85)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = `600 ${Math.round(f * 0.8)}px Inter, system-ui, sans-serif`;
      ctx.fillText(style.label, r.x + r.w / 2, plot.y + f * 0.3);
      ctx.font = `500 ${f}px Inter, system-ui, sans-serif`;
    }
    i = j + 1;
  }

  // Measured line, broken at every non-valid point and at any spacing larger than the resolution.
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = Math.max(1.5, f * 0.16);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let prev: SeriesPoint | null = null;
  for (const p of pts) {
    if (p.status !== 'valid' || p.value === null) {
      prev = null;
      continue;
    }
    const x = xOf(l, p.t);
    const y = yOf(l, p.value);
    if (prev && p.t - prev.t <= res * 1.5) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    prev = p;
  }
  ctx.stroke();

  // Isolated valid points (no neighbours) are drawn as dots so they remain visible.
  ctx.fillStyle = lineColor;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k]!;
    if (p.status !== 'valid' || p.value === null) continue;
    const before = pts[k - 1];
    const after = pts[k + 1];
    if (before?.status !== 'valid' && after?.status !== 'valid') {
      ctx.beginPath();
      ctx.arc(xOf(l, p.t), yOf(l, p.value), Math.max(2, f * 0.18), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Last valid sample marker; hollow when the sensor is not currently available.
  if (series.lastValid) {
    const x = xOf(l, series.lastValid.t);
    const y = yOf(l, series.lastValid.value);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(3, f * 0.32), 0, Math.PI * 2);
    if (o.availability === 'available') {
      ctx.fillStyle = lineColor;
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(8,14,20,0.9)';
      ctx.fill();
      ctx.strokeStyle = AVAILABILITY_STYLE[o.availability].color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(214,224,234,0.9)';
      ctx.textAlign = x > plot.x + plot.w * 0.7 ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.font = `600 ${Math.round(f * 0.78)}px Inter, system-ui, sans-serif`;
      ctx.fillText('LAST VALID', x + (ctx.textAlign === 'right' ? -f * 0.5 : f * 0.5), y - f * 0.3);
      ctx.font = `500 ${f}px Inter, system-ui, sans-serif`;
    }
  }
  ctx.restore();

  // Alert activation / recovery / evidence markers.
  if (o.markers && o.markers.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, plot.y, plot.w, plot.h);
    ctx.clip();
    for (const m of o.markers) {
      if (m.atMs < l.t0 || m.atMs > l.t1) continue;
      const x = xOf(l, m.atMs);
      const color =
        m.severity === 'CRITICAL' ? '#f87171' : m.severity === 'INSPECTION_REQUIRED' ? '#fb923c' : m.severity === 'MONITOR' ? '#fbbf24' : '#94a3b8';
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, f * 0.12);
      ctx.setLineDash(m.kind === 'resolved' ? [f * 0.25, f * 0.25] : []);
      ctx.beginPath();
      ctx.moveTo(x, plot.y);
      ctx.lineTo(x, plot.y + plot.h);
      ctx.stroke();
      ctx.setLineDash([]);
      const tri = Math.max(4, f * 0.35);
      ctx.fillStyle = color;
      ctx.beginPath();
      if (m.kind === 'activated') {
        ctx.moveTo(x, plot.y + tri);
        ctx.lineTo(x - tri * 0.7, plot.y);
        ctx.lineTo(x + tri * 0.7, plot.y);
      } else if (m.kind === 'resolved') {
        ctx.moveTo(x, plot.y + plot.h - tri);
        ctx.lineTo(x - tri * 0.7, plot.y + plot.h);
        ctx.lineTo(x + tri * 0.7, plot.y + plot.h);
      } else {
        ctx.arc(x, plot.y + f * 0.55, Math.max(2, f * 0.18), 0, Math.PI * 2);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  if (o.configVersion) {
    ctx.font = `600 ${Math.round(f * 0.7)}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(200,214,226,0.7)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`Limits: ${o.configVersion}`, plot.x + plot.w - 2, plot.y + 2);
  }

  // Hover crosshair + tooltip.
  if (o.hoverX !== undefined && o.hoverX !== null) {
    const p = nearestPoint(series, l, o.hoverX);
    if (p) {
      const x = xOf(l, p.t);
      ctx.strokeStyle = 'rgba(220,230,240,0.55)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, plot.y);
      ctx.lineTo(x, plot.y + plot.h);
      ctx.stroke();
      ctx.setLineDash([]);
      const text =
        p.status === 'valid'
          ? `${formatClock(p.t)}  ${formatValue(p.value, o.decimals)} ${series.unit}`
          : `${formatClock(p.t)}  ${GAP_STYLE[p.status].label}`;
      ctx.font = `600 ${f}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(text).width + f;
      const tx = Math.min(Math.max(plot.x, x - tw / 2), plot.x + plot.w - tw);
      ctx.fillStyle = 'rgba(16,24,32,0.95)';
      ctx.fillRect(tx, plot.y + 2, tw, f * 1.6);
      ctx.fillStyle = '#e6eef5';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, tx + f * 0.5, plot.y + 2 + f * 0.8);
      if (p.status === 'valid' && p.value !== null) {
        ctx.beginPath();
        ctx.arc(x, yOf(l, p.value), Math.max(3, f * 0.26), 0, Math.PI * 2);
        ctx.fillStyle = '#e6eef5';
        ctx.fill();
      }
    }
  }

  if (o.notice) {
    ctx.font = `600 ${Math.round(f * 0.74)}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(230,200,140,0.85)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(o.notice, rect.x + f * 0.4, rect.y + rect.h - f * 0.2);
  }
  ctx.restore();
  return l;
}
