// PNG export of the 2D / 3D views with the legend drawn into the image (the on-screen legend is HTML).
import { downloadBlob } from './download';

export interface LegendSpec {
  /** "Tecido — FSI: 0,26 · N: 0,017 m/m²" */
  title: string;
  /** Indicator colour bar, or cluster swatches. */
  color:
    | {
        kind: 'bar';
        label: string;
        stops: string[];
        ticks: string[];
        noData: { color: string; label: string };
      }
    | { kind: 'swatches'; label: string; items: { color: string; label: string }[] };
  /** Building grey bar (absent in 3D). */
  grey?: { label: string; from: string; to: string; ticks: string[] };
}

/** Draw the legend box at the bottom-right of a canvas context (CSS-pixel units, already scaled). */
export function drawLegend(ctx: CanvasRenderingContext2D, spec: LegendSpec, w: number, h: number) {
  const pad = 10;
  const bw = 290;
  const lineH = 15;
  const barH = 10;
  let rows = 1 + 1 + 1 + 1; // title, label, bar, ticks
  if (spec.color.kind === 'swatches') rows = 1 + 1 + Math.ceil(spec.color.items.length / 4);
  if (spec.grey) rows += 3;
  const bh = pad * 2 + rows * lineH + 8;
  const x0 = w - bw - 12;
  const y0 = h - bh - 12;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.strokeStyle = '#d9d9d2';
  ctx.lineWidth = 1;
  ctx.fillRect(x0, y0, bw, bh);
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, bw - 1, bh - 1);
  ctx.fillStyle = '#1d1f23';
  ctx.textBaseline = 'top';
  let y = y0 + pad;
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText(spec.title, x0 + pad, y, bw - 2 * pad);
  y += lineH + 4;
  ctx.font = '11px system-ui, sans-serif';
  const bar = (stops: string[], ticks: string[]) => {
    const g = ctx.createLinearGradient(x0 + pad, 0, x0 + bw - pad, 0);
    stops.forEach((c, i) => g.addColorStop(stops.length > 1 ? i / (stops.length - 1) : 0, c));
    ctx.fillStyle = g;
    ctx.fillRect(x0 + pad, y, bw - 2 * pad, barH);
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.strokeRect(x0 + pad + 0.5, y + 0.5, bw - 2 * pad - 1, barH - 1);
    y += barH + 3;
    ctx.fillStyle = '#1d1f23';
    ticks.forEach((tk, i) => {
      ctx.textAlign = i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center';
      ctx.fillText(tk, x0 + pad + ((bw - 2 * pad) * i) / Math.max(1, ticks.length - 1), y);
    });
    ctx.textAlign = 'left';
    y += lineH;
  };
  const c = spec.color;
  ctx.fillText(c.label, x0 + pad, y);
  if (c.kind === 'bar') {
    ctx.textAlign = 'right';
    ctx.fillText(c.noData.label, x0 + bw - pad, y);
    const tw = ctx.measureText(c.noData.label).width;
    ctx.fillStyle = c.noData.color;
    ctx.fillRect(x0 + bw - pad - tw - 14, y + 1, 10, 10);
    ctx.fillStyle = '#1d1f23';
    ctx.textAlign = 'left';
    y += lineH;
    bar(c.stops, c.ticks);
  } else {
    y += lineH;
    c.items.forEach((it, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = x0 + pad + col * 68;
      ctx.fillStyle = it.color;
      ctx.fillRect(x, y + row * lineH + 1, 10, 10);
      ctx.fillStyle = '#1d1f23';
      ctx.fillText(it.label, x + 14, y + row * lineH, 52);
    });
    y += Math.ceil(c.items.length / 4) * lineH;
  }
  if (spec.grey) {
    y += 4;
    ctx.fillText(spec.grey.label, x0 + pad, y);
    y += lineH;
    bar([spec.grey.from, spec.grey.to], spec.grey.ticks);
  }
  ctx.restore();
}

/** Compose the view canvas with the legend and download it as PNG. */
export function exportViewPng(source: HTMLCanvasElement, spec: LegendSpec | null, name: string) {
  const dpr = source.width / Math.max(1, source.clientWidth);
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0);
  if (spec) {
    ctx.scale(dpr, dpr);
    drawLegend(ctx, spec, source.clientWidth, source.clientHeight);
  }
  out.toBlob((b) => b && downloadBlob(name, b), 'image/png');
}
