// 2D Canvas map of the raw geometry: pan/zoom (d3-zoom), Flatbush picking, hover tooltip, scale bar.
import Flatbush from 'flatbush';
import { select } from 'd3-selection';
import 'd3-transition';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { RawDataset, Role } from '../dxf/dataset';
import type { BBox, Pt } from '../dxf/types';
import { bboxOf, distToLine, lineLength, pointInPolygon, polygonArea } from '../geom/ring';
import { fmt, t } from '../i18n';
import { hiddenLayers, visibleRoles } from '../store/app';

interface Feature {
  role: Role;
  idx: number;
  kind: 'poly' | 'line';
  rings: Pt[][];
  closed: boolean;
  layer: string;
  entity: string;
  path: Path2D;
  bbox: BBox;
}

const DRAW_ORDER: Role[] = ['lots', 'buildings', 'internal', 'external'];
/** Picking priority: the smaller, top-most things first. */
const PICK_ORDER: Role[] = ['external', 'internal', 'buildings', 'lots'];

const STYLE: Record<Role, { fill?: string; stroke: string; width: number }> = {
  lots: { fill: '#ece7d9', stroke: '#a69d84', width: 0.6 },
  buildings: { fill: '#4b5060', stroke: '#2b2f38', width: 0.4 },
  internal: { stroke: '#d0621b', width: 1.6 },
  external: { stroke: '#b3261e', width: 2.4 },
};

function buildFeatures(ds: RawDataset): Feature[] {
  const out: Feature[] = [];
  for (const role of DRAW_ORDER) {
    const r = ds.roles[role];
    if (!r) continue;
    r.polygons.forEach((p, idx) => {
      const path = new Path2D();
      for (const ring of p.rings) {
        ring.forEach((q, i) => (i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1])));
        path.closePath();
      }
      out.push({ role, idx, kind: 'poly', rings: p.rings, closed: true, layer: p.layer, entity: p.entity, path, bbox: bboxOf(p.rings[0]!) });
    });
    r.lines.forEach((l, idx) => {
      const path = new Path2D();
      l.pts.forEach((q, i) => (i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1])));
      if (l.closed) path.closePath();
      out.push({ role, idx, kind: 'line', rings: [l.pts], closed: l.closed, layer: l.layer, entity: l.entity, path, bbox: bboxOf(l.pts) });
    });
  }
  return out;
}

function niceLength(target: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(target)));
  const m = target / p;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
}

export function RawMap({ ds }: { ds: RawDataset }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tRef = useRef<ZoomTransform>(zoomIdentity);
  const zoomRef = useRef<ZoomBehavior<HTMLCanvasElement, unknown> | null>(null);
  const hoverRef = useRef<Feature | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; f: Feature } | null>(null);

  const features = useMemo(() => buildFeatures(ds), [ds]);
  const index = useMemo(() => {
    const ix = new Flatbush(Math.max(features.length, 1));
    if (!features.length) ix.add(0, 0, 0, 0);
    for (const f of features) ix.add(f.bbox.minX, f.bbox.minY, f.bbox.maxX, f.bbox.maxY);
    ix.finish();
    return ix;
  }, [features]);

  const isShown = (f: Feature) => visibleRoles.value[f.role] && !(hiddenLayers.value[f.role] ?? []).includes(f.layer);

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
    // world (y up) → screen
    ctx.setTransform(dpr * tr.k, 0, 0, -dpr * tr.k, dpr * tr.x, dpr * tr.y);
    ctx.lineJoin = 'round';
    for (const role of DRAW_ORDER) {
      const st = STYLE[role];
      for (const f of features) {
        if (f.role !== role || !isShown(f)) continue;
        if (f.kind === 'poly' && st.fill) {
          ctx.fillStyle = st.fill;
          ctx.fill(f.path, 'evenodd');
        }
        ctx.strokeStyle = st.stroke;
        ctx.lineWidth = st.width / tr.k;
        ctx.stroke(f.path);
      }
    }
    const hv = hoverRef.current;
    if (hv && isShown(hv)) {
      ctx.strokeStyle = '#ffb000';
      ctx.lineWidth = 3 / tr.k;
      ctx.stroke(hv.path);
    }
    // scale bar + north arrow (screen space)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const len = niceLength(120 / tr.k);
    const px = len * tr.k;
    const x0 = 16;
    const y0 = h - 20;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x0 - 6, y0 - 22, px + 60, 30);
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

  const fit = (animate = true) => {
    const c = canvasRef.current;
    if (!c || !zoomRef.current) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const b = ds.bbox;
    const k = 0.92 * Math.min(w / (b.maxX - b.minX || 1), h / (b.maxY - b.minY || 1));
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const tr = zoomIdentity.translate(w / 2 - k * cx, h / 2 + k * cy).scale(k);
    const sel = select(c);
    if (animate) sel.transition().duration(300).call(zoomRef.current.transform, tr);
    else sel.call(zoomRef.current.transform, tr);
  };

  // canvas sizing + zoom setup
  useEffect(() => {
    const c = canvasRef.current!;
    const wrap = wrapRef.current!;
    const z = d3zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([1e-3, 1e3])
      .on('zoom', (ev: { transform: ZoomTransform }) => {
        tRef.current = ev.transform;
        requestAnimationFrame(draw);
      });
    zoomRef.current = z;
    select(c).call(z);
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(wrap.clientWidth * dpr);
      c.height = Math.round(wrap.clientHeight * dpr);
      draw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    fit(false);
    return () => {
      ro.disconnect();
      select(c).on('.zoom', null);
    };
  }, [ds]);

  // redraw when visibility or language (number format) changes
  useEffect(() => {
    draw();
  });

  const onMove = (e: PointerEvent) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const tr = tRef.current;
    const x = (sx - tr.x) / tr.k;
    const y = -(sy - tr.y) / tr.k;
    const tol = 5 / tr.k;
    const cand = index.search(x - tol, y - tol, x + tol, y + tol).map((i) => features[i]!).filter(isShown);
    let hit: Feature | null = null;
    for (const role of PICK_ORDER) {
      for (const f of cand) {
        if (f.role !== role) continue;
        const ok = f.kind === 'poly' ? pointInPolygon(x, y, f.rings) : distToLine(x, y, f.rings[0]!, f.closed) <= tol;
        if (ok) {
          hit = f;
          break;
        }
      }
      if (hit) break;
    }
    if (hit !== hoverRef.current) {
      hoverRef.current = hit;
      requestAnimationFrame(draw);
    }
    setTip(hit ? { x: sx, y: sy, f: hit } : null);
  };

  const zoomBy = (k: number) => {
    const c = canvasRef.current;
    if (c && zoomRef.current) select(c).transition().duration(200).call(zoomRef.current.scaleBy, k);
  };

  const onKey = (e: KeyboardEvent) => {
    const c = canvasRef.current;
    if (!c || !zoomRef.current) return;
    const step = 60;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (e.key === '+' || e.key === '=') zoomBy(1.4);
    else if (e.key === '-') zoomBy(1 / 1.4);
    else if (e.key === '0') fit();
    else if (moves[e.key]) {
      const [dx, dy] = moves[e.key]!;
      select(c).call(zoomRef.current.translateBy, dx / tRef.current.k, dy / tRef.current.k);
    } else return;
    e.preventDefault();
  };

  // read signals so the component re-renders (and redraws) when they change
  void visibleRoles.value;
  void hiddenLayers.value;

  return (
    <div class="map-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        class="map-canvas"
        tabIndex={0}
        role="img"
        aria-label={t('map.canvasLabel')}
        onPointerMove={onMove}
        onPointerLeave={() => {
          hoverRef.current = null;
          setTip(null);
          requestAnimationFrame(draw);
        }}
        onKeyDown={onKey}
      />
      <div class="map-controls">
        <button class="btn icon" onClick={() => zoomBy(1.4)} aria-label={t('map.zoomIn')} title={t('map.zoomIn')}>
          +
        </button>
        <button class="btn icon" onClick={() => zoomBy(1 / 1.4)} aria-label={t('map.zoomOut')} title={t('map.zoomOut')}>
          −
        </button>
        <button class="btn" onClick={() => fit()} title={t('map.fit')}>
          {t('map.fit')}
        </button>
      </div>
      <p class="map-hint small muted">{t('map.hint')}</p>
      {tip && (
        <div class="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
          <strong>
            {t(`role.${tip.f.role}`)} · {t('tip.index')} {tip.f.idx + 1}
          </strong>
          <div>
            {t('tip.layer')}: {tip.f.layer} · {t('tip.entity')}: {tip.f.entity}
          </div>
          {tip.f.kind === 'poly' ? (
            <div>
              {t('tip.area')}: {fmt(polygonArea(tip.f.rings), 1)} m²
              {tip.f.rings.length > 1 && ` · ${t('tip.holes')}: ${tip.f.rings.length - 1}`}
            </div>
          ) : (
            <div>
              {t('tip.length')}: {fmt(lineLength(tip.f.rings[0]!, tip.f.closed), 1)} m
            </div>
          )}
          <div>
            {t('tip.vertices')}: {tip.f.rings.reduce((s, r) => s + r.length, 0)}
          </div>
        </div>
      )}
    </div>
  );
}
