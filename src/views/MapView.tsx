// Generic 2D Canvas map: layers of polygons, lines and point markers; pan/zoom (d3-zoom), Flatbush
// picking, hover tooltip, scale bar, north arrow, fit-to-view, focus on a point.
import Flatbush from 'flatbush';
import { select } from 'd3-selection';
import 'd3-transition';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { BBox, Pt } from '../dxf/types';
import { bboxOf, distToLine, pointInPolygon } from '../geom/ring';
import { fmt, t } from '../i18n';

export interface MapFeature {
  key: string;
  kind: 'poly' | 'line' | 'point';
  /** poly: list of polygons, each a list of rings; line: [[pts]]; point: [[[x, y]]]. */
  parts: Pt[][][];
  closed?: boolean;
  /** Per-feature colour overrides. */
  fill?: string;
  stroke?: string;
  /** Dash pattern in screen pixels (overrides the layer's). */
  dash?: number[];
  /** Tooltip lines (already translated). */
  tip: () => string[];
}

export interface LayerStyle {
  fill?: string;
  stroke: string;
  /** Stroke width in screen pixels. */
  width: number;
  dash?: number[];
  /** Point marker radius in screen pixels. */
  radius?: number;
}

export interface MapLayer {
  id: string;
  features: MapFeature[];
  style: LayerStyle;
  pickable?: boolean;
}

interface Built {
  layer: MapLayer;
  f: MapFeature;
  path: Path2D | null;
  bbox: BBox;
}

export const SELECT_COLOR = '#ffd400';
const HALO_COLOR = 'rgba(20,20,20,0.75)';
const HOVER_COLOR = '#38bdf8';

function niceLength(target: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(target)));
  const m = target / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
}

export interface MapViewProps {
  layers: MapLayer[];
  bbox: BBox;
  /** Layer ids currently shown. */
  visible: Record<string, boolean>;
  /** Feature key(s) to highlight (selection). */
  highlight?: string | string[] | null;
  /** Point to centre the view on (changes trigger an animated pan/zoom). */
  focus?: { at: Pt; seq: number } | null;
  /** Click on a feature (null = empty space). `add` = Shift/Ctrl/Cmd held. */
  onPick?: (key: string | null, add: boolean) => void;
  /** Interaction tool: pan (default), box or lasso selection. */
  tool?: 'pan' | 'box' | 'lasso';
  /** Area drawn with the box/lasso tool, in world coordinates. */
  onArea?: (poly: Pt[], add: boolean) => void;
  /** Export the current view (canvas) as an image. */
  onExport?: (canvas: HTMLCanvasElement) => void;
  /** Overlay inside the viewport (legend). */
  children?: ComponentChildren;
  label?: string;
}

export function MapView({
  layers,
  bbox,
  visible,
  highlight,
  focus,
  onPick,
  tool = 'pan',
  onArea,
  onExport,
  children,
  label,
}: MapViewProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tRef = useRef<ZoomTransform>(zoomIdentity);
  const zoomRef = useRef<ZoomBehavior<HTMLCanvasElement, unknown> | null>(null);
  const hoverRef = useRef<Built | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const [area, setArea] = useState<Pt[] | null>(null); // screen coordinates while drawing
  const toolRef = useRef(tool);
  toolRef.current = tool;

  const built = useMemo(() => {
    const out: Built[] = [];
    for (const layer of layers) {
      for (const f of layer.features) {
        let path: Path2D | null = null;
        if (f.kind !== 'point') {
          path = new Path2D();
          for (const poly of f.parts)
            for (const ring of poly) {
              ring.forEach((q, i) => (i ? path!.lineTo(q[0], q[1]) : path!.moveTo(q[0], q[1])));
              if (f.kind === 'poly' || f.closed) path.closePath();
            }
        }
        out.push({ layer, f, path, bbox: bboxOf(f.parts.flatMap((p) => p[0] ?? [])) });
      }
    }
    return out;
  }, [layers]);

  const index = useMemo(() => {
    const ix = new Flatbush(Math.max(built.length, 1));
    if (!built.length) ix.add(0, 0, 0, 0);
    for (const b of built) ix.add(b.bbox.minX, b.bbox.minY, b.bbox.maxX, b.bbox.maxY);
    ix.finish();
    return ix;
  }, [built]);

  const byKey = useMemo(() => new Map(built.map((b) => [b.f.key, b])), [built]);
  const visRef = useRef(visible);
  visRef.current = visible;
  const hlRef = useRef(highlight);
  hlRef.current = highlight;

  // Event handlers registered once (zoom, resize) must call the *latest* draw, which closes over the
  // current layers; calling a stale draw repainted old colours while panning.
  const drawRef = useRef<() => void>(() => {});
  const redraw = () => requestAnimationFrame(() => drawRef.current());
  const draw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    const tr = tRef.current;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const world = () => ctx.setTransform(dpr * tr.k, 0, 0, -dpr * tr.k, dpr * tr.x, dpr * tr.y);
    const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toScreen = (p: Pt): Pt => [p[0] * tr.k + tr.x, -p[1] * tr.k + tr.y];
    for (const layer of layers) {
      if (!visRef.current[layer.id]) continue;
      const st = layer.style;
      for (const b of built) {
        if (b.layer !== layer) continue;
        if (b.f.kind === 'point') {
          screen();
          const [x, y] = toScreen(b.f.parts[0]![0]![0]!);
          if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
          ctx.beginPath();
          ctx.arc(x, y, st.radius ?? 5, 0, Math.PI * 2);
          ctx.fillStyle = b.f.fill ?? st.fill ?? st.stroke;
          ctx.fill();
          ctx.lineWidth = st.width;
          ctx.strokeStyle = b.f.stroke ?? st.stroke;
          ctx.stroke();
          continue;
        }
        world();
        if (b.f.kind === 'poly' && (b.f.fill ?? st.fill)) {
          ctx.fillStyle = (b.f.fill ?? st.fill)!;
          ctx.fill(b.path!, 'evenodd');
        }
        if (st.width > 0) {
          ctx.strokeStyle = b.f.stroke ?? st.stroke;
          ctx.lineWidth = st.width / tr.k;
          const dash = b.f.dash ?? st.dash;
          ctx.setLineDash(dash ? dash.map((d) => d / tr.k) : []);
          ctx.stroke(b.path!);
          ctx.setLineDash([]);
        }
      }
    }
    // highlight (selected) and hover
    const hl = hlRef.current;
    const hlKeys = hl === null || hl === undefined ? [] : Array.isArray(hl) ? hl : [hl];
    // selection in yellow (as in CAD tools) over a dark halo, so it shows on any fill; hover in light blue
    for (const [b, color, wpx] of [
      ...hlKeys.map((k) => [byKey.get(k), SELECT_COLOR, 3] as const),
      [hoverRef.current, HOVER_COLOR, 3],
    ] as [Built | undefined | null, string, number][]) {
      if (!b || !visRef.current[b.layer.id]) continue;
      for (const [c, extra] of [
        [HALO_COLOR, 2.5],
        [color, 0],
      ] as const) {
        if (b.f.kind === 'point') {
          screen();
          const [x, y] = toScreen(b.f.parts[0]![0]![0]!);
          ctx.beginPath();
          ctx.arc(x, y, (b.layer.style.radius ?? 5) + 4, 0, Math.PI * 2);
          ctx.strokeStyle = c;
          ctx.lineWidth = wpx + extra;
          ctx.stroke();
        } else {
          world();
          ctx.strokeStyle = c;
          ctx.lineWidth = (wpx + extra) / tr.k;
          ctx.stroke(b.path!);
        }
      }
    }
    // scale bar + north arrow
    screen();
    const len = niceLength(120 / tr.k);
    const px = len * tr.k;
    const x0 = 16;
    // narrow viewport: the bar goes above the legend (lower right) instead of under it
    const lg = wrapRef.current?.querySelector<HTMLElement>('.legend');
    const y0 = lg && x0 + px + 64 > w - lg.offsetWidth - 12 ? h - lg.offsetHeight - 44 : h - 20;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x0 - 6, y0 - 22, px + 64, 30);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - 6);
    ctx.lineTo(x0, y0);
    ctx.lineTo(x0 + px, y0);
    ctx.lineTo(x0 + px, y0 - 6);
    ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${fmt(len, 0)} m`, x0 + px + 6, y0 + 1);
    const nx = w - 28;
    ctx.beginPath();
    ctx.moveTo(nx, 14);
    ctx.lineTo(nx - 7, 34);
    ctx.lineTo(nx, 29);
    ctx.lineTo(nx + 7, 34);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillText('N', nx, 48);
    ctx.textAlign = 'start';
  };

  const fitTransform = () => {
    const c = canvasRef.current!;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const k = 0.92 * Math.min(w / (bbox.maxX - bbox.minX || 1), h / (bbox.maxY - bbox.minY || 1));
    const cx = (bbox.minX + bbox.maxX) / 2;
    const cy = (bbox.minY + bbox.maxY) / 2;
    return zoomIdentity.translate(w / 2 - k * cx, h / 2 + k * cy).scale(k);
  };

  const fit = (animate = true) => {
    const c = canvasRef.current;
    if (!c || !zoomRef.current) return;
    const sel = select(c);
    if (animate) sel.transition().duration(300).call(zoomRef.current.transform, fitTransform());
    else sel.call(zoomRef.current.transform, fitTransform());
  };

  useEffect(() => {
    const c = canvasRef.current!;
    const wrap = wrapRef.current!;
    const z = d3zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([1e-3, 1e3])
      // with a selection tool active, dragging draws the area; the wheel still zooms
      .filter((ev: Event) => ev.type === 'wheel' || (toolRef.current === 'pan' && !(ev as MouseEvent).button))
      .on('zoom', (ev: { transform: ZoomTransform }) => {
        tRef.current = ev.transform;
        redraw();
      });
    zoomRef.current = z;
    select(c).call(z).on('dblclick.zoom', null);
    let first = true;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(wrap.clientWidth * dpr);
      c.height = Math.round(wrap.clientHeight * dpr);
      // fit once the container has its real size (a 0-height pass would give zoom = 0)
      if (first && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
        first = false;
        fit(false);
      }
      drawRef.current();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    return () => {
      ro.disconnect();
      select(c).on('.zoom', null);
    };
    // re-fit only when the extent changes
  }, [bbox.minX, bbox.minY, bbox.maxX, bbox.maxY]);

  // keep the latest draw for the handlers, and redraw on any prop change
  drawRef.current = draw;
  // layout effect: the canvas is repainted before the browser paints, so it never lags the legend
  useLayoutEffect(() => {
    draw();
  });

  // focus on a point (e.g. a fix selected in the report)
  useEffect(() => {
    const c = canvasRef.current;
    if (!focus || !c || !zoomRef.current) return;
    const k = Math.max(tRef.current.k, fitTransform().k * 6);
    const tr = zoomIdentity
      .translate(c.clientWidth / 2 - k * focus.at[0], c.clientHeight / 2 + k * focus.at[1])
      .scale(k);
    select(c).transition().duration(400).call(zoomRef.current.transform, tr);
  }, [focus?.seq]);

  const pick = (sx: number, sy: number): Built | null => {
    const tr = tRef.current;
    const x = (sx - tr.x) / tr.k;
    const y = -(sy - tr.y) / tr.k;
    const tol = 6 / tr.k;
    const cand = index
      .search(x - tol, y - tol, x + tol, y + tol)
      .map((i) => built[i]!)
      .filter((b) => visRef.current[b.layer.id] && b.layer.pickable !== false);
    // top-most layer first; within a layer, smallest feature first
    const order = new Map(layers.map((l, i) => [l, i]));
    cand.sort(
      (a, b) =>
        order.get(b.layer)! - order.get(a.layer)! ||
        (a.bbox.maxX - a.bbox.minX) * (a.bbox.maxY - a.bbox.minY) -
          (b.bbox.maxX - b.bbox.minX) * (b.bbox.maxY - b.bbox.minY),
    );
    for (const b of cand) {
      if (b.f.kind === 'point') {
        const p = b.f.parts[0]![0]![0]!;
        if (Math.hypot(p[0] - x, p[1] - y) * tr.k <= (b.layer.style.radius ?? 5) + 3) return b;
      } else if (b.f.kind === 'poly') {
        if (b.f.parts.some((poly) => pointInPolygon(x, y, poly))) return b;
      } else if (b.f.parts.some((poly) => poly.some((r) => distToLine(x, y, r, !!b.f.closed) <= tol)))
        return b;
    }
    return null;
  };

  const onMove = (e: PointerEvent) => {
    if (area) {
      const p = local(e);
      setArea(toolRef.current === 'box' ? [area[0]!, p] : [...area, p]);
      return;
    }
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = pick(sx, sy);
    if (hit !== hoverRef.current) {
      hoverRef.current = hit;
      redraw();
    }
    setTip(hit ? { x: sx, y: sy, lines: hit.f.tip() } : null);
  };

  const onClick = (e: MouseEvent) => {
    if (!onPick || toolRef.current !== 'pan') return;
    const rect = canvasRef.current!.getBoundingClientRect();
    onPick(
      pick(e.clientX - rect.left, e.clientY - rect.top)?.f.key ?? null,
      e.shiftKey || e.ctrlKey || e.metaKey,
    );
  };

  // ---- box / lasso selection
  const local = (e: PointerEvent): Pt => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };
  const onDown = (e: PointerEvent) => {
    if (toolRef.current === 'pan' || e.button !== 0) return;
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    setArea([local(e)]);
  };
  const onUp = (e: PointerEvent) => {
    if (!area) return;
    const pts = toolRef.current === 'box' ? boxOf(area[0]!, local(e)) : area;
    setArea(null);
    if (pts.length < 3 || !onArea) return;
    const tr = tRef.current;
    onArea(
      pts.map(([x, y]) => [(x - tr.x) / tr.k, -(y - tr.y) / tr.k]),
      e.shiftKey || e.ctrlKey || e.metaKey,
    );
  };
  const boxOf = (a: Pt, b: Pt): Pt[] => [a, [b[0], a[1]], b, [a[0], b[1]]];

  const zoomBy = (k: number) => {
    const c = canvasRef.current;
    if (c && zoomRef.current) select(c).transition().duration(200).call(zoomRef.current.scaleBy, k);
  };

  const onKey = (e: KeyboardEvent) => {
    const c = canvasRef.current;
    if (!c || !zoomRef.current) return;
    const step = 60;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (e.key === '+' || e.key === '=') zoomBy(1.4);
    else if (e.key === '-') zoomBy(1 / 1.4);
    else if (e.key === '0') fit();
    else if (moves[e.key]) {
      const [dx, dy] = moves[e.key]!;
      select(c).call(zoomRef.current.translateBy, dx / tRef.current.k, dy / tRef.current.k);
    } else return;
    e.preventDefault();
  };

  const w = wrapRef.current?.clientWidth ?? 0;
  return (
    <div class="map-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        class="map-canvas"
        tabIndex={0}
        role="img"
        aria-label={label ?? t('map.canvasLabel')}
        onPointerMove={onMove}
        onPointerLeave={() => {
          hoverRef.current = null;
          setTip(null);
          redraw();
        }}
        onClick={onClick}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onKeyDown={onKey}
        style={{ cursor: tool === 'pan' ? undefined : 'crosshair' }}
      />
      {area && area.length > 1 && (
        <svg class="map-area" aria-hidden="true">
          <polygon
            points={(tool === 'box' ? boxOf(area[0]!, area[1]!) : area).map((p) => p.join(',')).join(' ')}
          />
        </svg>
      )}
      <div class="map-controls">
        <button
          class="btn icon"
          onClick={() => zoomBy(1.4)}
          aria-label={t('map.zoomIn')}
          title={t('map.zoomIn')}
        >
          +
        </button>
        <button
          class="btn icon"
          onClick={() => zoomBy(1 / 1.4)}
          aria-label={t('map.zoomOut')}
          title={t('map.zoomOut')}
        >
          −
        </button>
        <button class="btn" onClick={() => fit()}>
          {t('map.fit')}
        </button>
        {onExport && (
          <button
            class="btn"
            onClick={() => canvasRef.current && onExport(canvasRef.current)}
            title={t('map.exportPng')}
          >
            PNG
          </button>
        )}
      </div>
      <p class="map-hint small muted">{t('map.hint')}</p>
      {children}
      {tip && (
        <div
          class="tooltip"
          style={{ left: Math.min(tip.x + 14, Math.max(0, w - 290)), top: tip.y + 14 }}
          role="tooltip"
        >
          {tip.lines.map((l, i) => (i === 0 ? <strong key={i}>{l}</strong> : <div key={i}>{l}</div>))}
        </div>
      )}
    </div>
  );
}
