import { fmt } from '../core/util';

// Lightweight canvas charts: thin 2px lines, recessive grid, crosshair tooltip.
// Categorical metric series use the validated dark-mode palette; faction and
// religion series use their own map colours so identity matches the map.

export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

export interface Series { name: string; color: string; values: number[]; }
export interface ChartOpts {
  xs: number[]; // x values (years)
  series: Series[];
  stacked?: boolean;
  yFmt?: (v: number) => string;
  xLabel?: (x: number) => string;
  title?: string;
  minY?: number;
}

const charts = new WeakMap<HTMLCanvasElement, { opts: ChartOpts; hover: number | null }>();

export function drawChart(cv: HTMLCanvasElement, opts: ChartOpts) {
  let st = charts.get(cv);
  if (!st) {
    st = { opts, hover: null };
    charts.set(cv, st);
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    cv.parentElement?.appendChild(tip);
    cv.addEventListener('mousemove', (e) => {
      const s = charts.get(cv)!;
      const r = cv.getBoundingClientRect();
      const n = s.opts.xs.length;
      if (n < 2) return;
      const { pl, pr } = pads(cv);
      const fx = (e.clientX - r.left - pl) / (r.width - pl - pr);
      s.hover = Math.max(0, Math.min(n - 1, Math.round(fx * (n - 1))));
      render(cv, s.opts, s.hover);
      const o = s.opts;
      const i = s.hover;
      const rows = o.series.filter((x) => x.values[i] !== undefined && (!o.stacked || x.values[i] > 0)).slice(0, 10)
        .map((x) => `<div><i style="background:${x.color}"></i>${x.name}<b>${(o.yFmt ?? defFmt)(x.values[i])}</b></div>`).join('');
      tip.innerHTML = `<div class="tt">${o.xLabel ? o.xLabel(o.xs[i]) : `Year ${Math.floor(o.xs[i])}`}</div>${rows}`;
      tip.style.display = 'block';
      const tx = e.clientX - r.left + 14;
      tip.style.left = `${tx + 160 > r.width ? tx - 180 : tx}px`;
      tip.style.top = `${Math.max(0, e.clientY - r.top - 20)}px`;
    });
    cv.addEventListener('mouseleave', () => {
      const s = charts.get(cv)!;
      s.hover = null;
      tip.style.display = 'none';
      render(cv, s.opts, null);
    });
  }
  st.opts = opts;
  render(cv, opts, st.hover);
}

const defFmt = (v: number) => fmt(v, v < 10 && v % 1 ? 2 : 0);
function pads(cv: HTMLCanvasElement) { return { pl: 42, pr: 10, pt: 10, pb: 20, w: cv.clientWidth, h: cv.clientHeight }; }

function render(cv: HTMLCanvasElement, o: ChartOpts, hover: number | null) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const { pl, pr, pt, pb } = pads(cv);
  const n = o.xs.length;
  ctx.font = '10px Inter, system-ui, sans-serif';
  if (n < 2) {
    ctx.fillStyle = '#8b93a5';
    ctx.textAlign = 'center';
    ctx.fillText('History is still being written…', W / 2, H / 2);
    return;
  }
  // stacking
  const stacks: number[][] = [];
  if (o.stacked) {
    const acc = new Array(n).fill(0);
    for (const s of o.series) { const row = s.values.map((v, i) => (acc[i] += v || 0)); stacks.push(row.slice()); }
  }
  let maxY = o.minY ?? 0, minY = 0;
  if (o.stacked) for (const v of stacks[stacks.length - 1] ?? []) maxY = Math.max(maxY, v);
  else for (const s of o.series) for (const v of s.values) { if (v > maxY) maxY = v; if (v < minY) minY = v; }
  if (maxY === minY) maxY = minY + 1;
  const niceMax = nice(maxY);
  const X = (i: number) => pl + (i / (n - 1)) * (W - pl - pr);
  const Y = (v: number) => pt + (1 - (v - minY) / (niceMax - minY)) * (H - pt - pb);
  // grid
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.fillStyle = '#7d8597';
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let k = 0; k <= 4; k++) {
    const v = minY + ((niceMax - minY) * k) / 4;
    const y = Math.round(Y(v)) + 0.5;
    ctx.beginPath(); ctx.moveTo(pl, y); ctx.lineTo(W - pr, y); ctx.stroke();
    ctx.fillText((o.yFmt ?? defFmt)(v), pl - 6, y);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const ticks = Math.min(6, n);
  for (let k = 0; k < ticks; k++) {
    const i = Math.round((k / (ticks - 1)) * (n - 1));
    ctx.fillText(o.xLabel ? o.xLabel(o.xs[i]) : `Y${Math.floor(o.xs[i])}`, X(i), H - pb + 5);
  }
  // series
  if (o.stacked) {
    for (let si = o.series.length - 1; si >= 0; si--) {
      const top = stacks[si], bot = si > 0 ? stacks[si - 1] : new Array(n).fill(0);
      ctx.beginPath();
      for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(top[i]));
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(X(i), Y(bot[i]));
      ctx.closePath();
      ctx.fillStyle = o.series[si].color;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      // surface gap between stacked fills
      ctx.strokeStyle = '#0f1522';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(top[i]));
      ctx.stroke();
    }
  } else {
    for (const s of o.series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.values.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
      ctx.stroke();
    }
  }
  if (hover !== null) {
    const x = X(hover);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, pt); ctx.lineTo(x, H - pb); ctx.stroke();
    if (!o.stacked) for (const s of o.series) {
      const v = s.values[hover];
      if (v === undefined) continue;
      ctx.fillStyle = s.color;
      ctx.strokeStyle = '#0f1522';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, Y(v), 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
}

function nice(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function legend(series: Series[]): string {
  return `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>`;
}

/** Tiny inline sparkline (SVG) for stat tiles. */
export function sparkline(values: number[], color = '#338ced', w = 90, h = 22): string {
  if (values.length < 2) return '';
  let mn = Infinity, mx = -Infinity;
  for (const v of values) { if (v < mn) mn = v; if (v > mx) mx = v; }
  if (mx === mn) mx = mn + 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - mn) / (mx - mn)) * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}
