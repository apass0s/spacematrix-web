// Spacemate diagram (PROMPT §7.3; Berghauser Pont & Haupt 2023, p. 99): x = GSI (0–1), y = FSI.
// Lots ●, islands ■, fabric ▲. Background isolines: L (rays FSI = L·GSI) and OSR (FSI = (1 − GSI)/OSR).
import { useEffect, useRef, useState } from 'preact/hooks';
import { fmt, t } from '../i18n';

export interface SmPoint {
  id: string;
  kind: 'lot' | 'island' | 'fabric';
  GSI: number;
  FSI: number;
  L: number | null;
  OSR: number | null;
  color: string;
  cluster?: number;
}

export interface SpacemateProps {
  points: SmPoint[];
  yMax: number;
  isolines: boolean;
  /** Active chain: lot → island → fabric (ids; lot may be null). */
  active: { lot: string | null; island: string | null } | null;
  onPick: (p: SmPoint | null) => void;
  svgRef?: { current: SVGSVGElement | null };
  /** Existing-scenario points drawn as outlines only (proposal comparison). */
  ghosts?: SmPoint[];
  /** existing → proposal arrows (island and fabric), in (GSI, FSI). */
  arrows?: { from: [number, number]; to: [number, number] }[];
}

export const L_VALUES = [1, 2, 3, 4, 5, 6, 8, 10, 15];
export const OSR_VALUES = [0.1, 0.2, 0.3, 0.5, 1, 2, 4];
const M = { l: 46, r: 40, t: 12, b: 38 };

/** Endpoint of the L ray inside the box [0,1] × [0,yMax]. */
export function lRayEnd(L: number, yMax: number): [number, number] {
  return L <= yMax ? [1, L] : [yMax / L, yMax];
}
/** OSR curve samples inside the box, or [] if it lies outside. */
export function osrCurve(O: number, yMax: number, n = 40): [number, number][] {
  const g0 = Math.max(0, 1 - O * yMax);
  if (g0 >= 1) return [];
  return Array.from({ length: n + 1 }, (_, i) => {
    const g = g0 + ((1 - g0) * i) / n;
    return [g, (1 - g) / O] as [number, number];
  });
}

export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export function Spacemate({
  points,
  yMax,
  isolines,
  active,
  onPick,
  svgRef,
  ghosts = [],
  arrows = [],
}: SpacemateProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 480, h: 400 });
  const [hover, setHover] = useState<{ p: SmPoint; x: number; y: number } | null>(null);
  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() =>
      setSize({ w: Math.max(240, el.clientWidth), h: Math.max(220, el.clientHeight) }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = size;
  const pw = w - M.l - M.r;
  const ph = h - M.t - M.b;
  const X = (g: number) => M.l + g * pw;
  const Y = (f: number) => M.t + ph - (f / yMax) * ph;
  const yTicks = Array.from({ length: 6 }, (_, i) => (yMax * i) / 5);
  const isActive = (p: SmPoint) =>
    !active || p.kind === 'fabric' || p.id === active.lot || p.id === active.island;
  const chain = active
    ? points
        .filter((p) => p.id === active.lot)
        .concat(
          points.filter((p) => p.id === active.island),
          points.filter((p) => p.kind === 'fabric'),
        )
    : [];
  const order = { lot: 0, island: 1, fabric: 2 } as const;
  const sorted = [...points].sort(
    (a, b) => order[a.kind] - order[b.kind] || Number(isActive(a)) - Number(isActive(b)),
  );

  const mark = (p: SmPoint, emph: boolean) => {
    const x = X(Math.min(1, Math.max(0, p.GSI)));
    const y = Y(Math.min(yMax, Math.max(0, p.FSI)));
    const common = {
      fill: p.color,
      stroke: emph ? '#0b0b0b' : '#ffffff',
      'stroke-width': emph ? 2 : p.kind === 'lot' ? 0.6 : 1,
      opacity: isActive(p) ? 1 : 0.22,
      onMouseEnter: () => setHover({ p, x, y }),
      onMouseLeave: () => setHover(null),
      onClick: (e: MouseEvent) => {
        e.stopPropagation();
        onPick(p);
      },
      style: { cursor: 'pointer' },
      'data-id': p.id,
    };
    if (p.kind === 'lot') return <circle key={p.id} cx={x} cy={y} r={emph ? 5.5 : 3.6} {...common} />;
    if (p.kind === 'island') {
      const s = emph ? 12 : 8;
      return <rect key={p.id} x={x - s / 2} y={y - s / 2} width={s} height={s} {...common} />;
    }
    const s = emph ? 15 : 13;
    return (
      <path
        key={p.id}
        d={`M${x},${y - s * 0.62} L${x + s / 2},${y + s * 0.38} L${x - s / 2},${y + s * 0.38} Z`}
        {...common}
        stroke="#ffffff"
        stroke-width={1.5}
      />
    );
  };

  const tip = hover?.p;
  return (
    <div class="spacemate" ref={wrap}>
      <svg
        ref={(el) => {
          if (svgRef) svgRef.current = el;
        }}
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={t('sm.label')}
        font-family="system-ui, sans-serif"
        font-size="11"
        onClick={() => onPick(null)}
      >
        <rect x={0} y={0} width={w} height={h} fill="#ffffff" />
        <defs>
          <marker
            id="sm-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" fill="#0b7a3e" />
          </marker>
          <clipPath id="sm-plot">
            <rect x={M.l} y={M.t} width={pw} height={ph} />
          </clipPath>
        </defs>
        {/* grid + axes */}
        {Array.from({ length: 11 }, (_, i) => i / 10).map((g) => (
          <g key={`x${g}`}>
            <line x1={X(g)} x2={X(g)} y1={M.t} y2={M.t + ph} stroke="#eeeeee" />
            <text x={X(g)} y={M.t + ph + 14} text-anchor="middle" fill="#444">
              {fmt(g, 1)}
            </text>
          </g>
        ))}
        {yTicks.map((f) => (
          <g key={`y${f}`}>
            <line x1={M.l} x2={M.l + pw} y1={Y(f)} y2={Y(f)} stroke="#eeeeee" />
            <text x={M.l - 6} y={Y(f) + 4} text-anchor="end" fill="#444">
              {fmt(f, yMax < 2 ? 2 : 1)}
            </text>
          </g>
        ))}
        <rect x={M.l} y={M.t} width={pw} height={ph} fill="none" stroke="#999" />
        <text x={M.l + pw / 2} y={h - 6} text-anchor="middle" fill="#222" font-weight="600">
          GSI
        </text>
        <text
          x={12}
          y={M.t + ph / 2}
          text-anchor="middle"
          fill="#222"
          font-weight="600"
          transform={`rotate(-90 12 ${M.t + ph / 2})`}
        >
          FSI
        </text>
        {/* isolines */}
        {isolines && (
          <g clip-path="url(#sm-plot)" class="isolines">
            {L_VALUES.map((L) => {
              const [g, f] = lRayEnd(L, yMax);
              return (
                <line
                  key={`L${L}`}
                  x1={X(0)}
                  y1={Y(0)}
                  x2={X(g)}
                  y2={Y(f)}
                  stroke="#9aa6b2"
                  stroke-width={0.8}
                  stroke-dasharray="4 3"
                />
              );
            })}
            {OSR_VALUES.map((O) => {
              const c = osrCurve(O, yMax);
              if (!c.length) return null;
              return (
                <polyline
                  key={`O${O}`}
                  points={c.map(([g, f]) => `${X(g)},${Y(f)}`).join(' ')}
                  fill="none"
                  stroke="#c7a27a"
                  stroke-width={0.8}
                />
              );
            })}
          </g>
        )}
        {isolines && (
          <g class="iso-labels" fill="#6f7b86" font-size="10">
            {L_VALUES.map((L) => {
              const [g, f] = lRayEnd(L, yMax);
              return (
                <text
                  key={`tL${L}`}
                  x={X(g) + (g >= 1 ? 3 : 0)}
                  y={Y(f) + (g >= 1 ? 3 : -3)}
                  text-anchor={g >= 1 ? 'start' : 'middle'}
                >
                  L{fmt(L, 0)}
                </text>
              );
            })}
            {OSR_VALUES.map((O) => {
              const c = osrCurve(O, yMax);
              if (!c.length) return null;
              const [g, f] = c[0]!;
              return (
                <text key={`tO${O}`} x={X(g) + 3} y={Y(f) + (f >= yMax - 1e-9 ? 10 : -3)} fill="#a07c55">
                  OSR {fmt(O, O < 1 ? 1 : 0)}
                </text>
              );
            })}
          </g>
        )}
        {/* existing scenario (ghosts) and existing → proposal arrows */}
        <g clip-path="url(#sm-plot)" class="ghosts" pointer-events="none">
          {ghosts.map((p) => {
            const x = X(Math.min(1, Math.max(0, p.GSI)));
            const y = Y(Math.min(yMax, Math.max(0, p.FSI)));
            const common = {
              fill: 'none',
              stroke: p.color,
              'stroke-width': 1.4,
              opacity: 0.9,
              'data-ghost': p.id,
            };
            if (p.kind === 'lot') return <circle key={`g${p.id}`} cx={x} cy={y} r={3.6} {...common} />;
            if (p.kind === 'island')
              return <rect key={`g${p.id}`} x={x - 4} y={y - 4} width={8} height={8} {...common} />;
            return (
              <path
                key="gfabric"
                d={`M${x},${y - 8} L${x + 6.5},${y + 5} L${x - 6.5},${y + 5} Z`}
                {...common}
              />
            );
          })}
          {arrows.map((a, i) => (
            <line
              key={`a${i}`}
              x1={X(a.from[0])}
              y1={Y(a.from[1])}
              x2={X(a.to[0])}
              y2={Y(a.to[1])}
              stroke="#0b7a3e"
              stroke-width={2}
              marker-end="url(#sm-arrow)"
            />
          ))}
        </g>
        {/* points */}
        <g clip-path="url(#sm-plot)">
          {sorted.map((p) => mark(p, false))}
          {chain.length > 1 && (
            <polyline
              points={chain.map((p) => `${X(p.GSI)},${Y(p.FSI)}`).join(' ')}
              fill="none"
              stroke="#0b0b0b"
              stroke-width={3}
              pointer-events="none"
              stroke-linejoin="round"
            />
          )}
          {chain.map((p) => mark(p, true))}
        </g>
      </svg>
      {tip && hover && (
        <div
          class="tooltip"
          style={{ left: Math.min(hover.x + 12, w - 200), top: hover.y + 12 }}
          role="tooltip"
        >
          <strong>
            {t(`entity.${tip.kind}`)} {tip.kind !== 'fabric' ? tip.id : ''}
          </strong>
          <div>
            GSI {fmt(tip.GSI, 3)} · FSI {fmt(tip.FSI, 3)}
          </div>
          <div>
            L {tip.L === null ? '—' : fmt(tip.L, 2)} · OSR {tip.OSR === null ? '—' : fmt(tip.OSR, 3)}
          </div>
          {tip.cluster !== undefined && <div>{t('sm.cluster', { n: tip.cluster + 1 })}</div>}
        </div>
      )}
    </div>
  );
}
