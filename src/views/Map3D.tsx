// 3D map (PROMPT §7.2): buildings extruded to their height in one neutral colour; lots or islands as
// flat coloured surfaces (same scale as 2D); network lines; orbit/pan/zoom; picking in sync with 2D.
// Loaded lazily (three.js stays out of the initial bundle).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { BBox, Pt } from '../dxf/types';
import type { MPoly } from '../geom/jsts';
import { t } from '../i18n';
import type { Indicators } from '../indicators/compute';
import type { CleanResult } from '../model/types';
import { NET_COLOR, tipFor, type MapStyle } from './layers';
import { SEVERITY_COLOR } from '../ui/fixText';

export interface Map3DProps {
  r: CleanResult;
  ind: Indicators;
  style: MapStyle;
  visible: Record<string, boolean>;
  highlight: string[];
  bbox: BBox;
  onPick: (key: string | null, add: boolean) => void;
  /** Fix types hidden from the Problems layer. */
  hiddenFixTypes: string[];
  /** Export the current view (WebGL canvas) as an image. */
  onExport?: (canvas: HTMLCanvasElement) => void;
  /** Overlay inside the viewport (legend). */
  children?: ComponentChildren;
}

const BUILDING_COLOR = new THREE.Color('#dcd8cf');
const SELECTED_COLOR = new THREE.Color('#ffd400');
const BASE_COLOR = '#f3f1ea';
/**
 * The ground layers are (almost) coplanar: from far away the depth buffer cannot tell them apart and they
 * flicker (z-fighting). So they ignore depth and are painted in a fixed order, before the buildings, which
 * then cover them. (The camera never goes below the ground.)
 */
const GROUND = { depthTest: false, depthWrite: false } as const;
const ORDER = { flat: 0, lines: 1, focus: 2, buildings: 3, problems: 4 } as const;
const Z = { islands: 0, lots: 0.05, outlines: 0.12, network: 0.18, focus: 0.3 };

/** A feature-indexed mesh: triangle → feature key, and vertex range per feature (for colouring). */
interface Indexed {
  mesh: THREE.Mesh;
  triKey: string[];
  ranges: Map<string, [number, number]>;
}

let dotTex: THREE.Texture | null = null;
/** White disc with a dark ring; multiplied by the point colour → coloured marker with a dark outline. */
function dotTexture(): THREE.Texture {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d')!;
  x.beginPath();
  x.arc(16, 16, 15, 0, Math.PI * 2);
  x.fillStyle = '#222';
  x.fill();
  x.beginPath();
  x.arc(16, 16, 12, 0, Math.PI * 2);
  x.fillStyle = '#fff';
  x.fill();
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}

function shapesOf(mp: MPoly): THREE.Shape[] {
  return mp.map((poly) => {
    const s = new THREE.Shape(poly[0]!.map((p) => new THREE.Vector2(p[0], p[1])));
    for (const h of poly.slice(1)) s.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1]))));
    return s;
  });
}

/** Merge per-feature geometries into one mesh, keeping the triangle → key map. */
function indexedMesh(
  items: { key: string; geoms: THREE.BufferGeometry[]; color: THREE.Color }[],
  material: THREE.Material,
): Indexed | null {
  const all: THREE.BufferGeometry[] = [];
  const triKey: string[] = [];
  const ranges = new Map<string, [number, number]>();
  let v0 = 0;
  for (const it of items) {
    for (let g of it.geoms) {
      if (g.index) g = g.toNonIndexed();
      g.deleteAttribute('uv');
      const n = g.attributes.position!.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) it.color.toArray(col, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      all.push(g);
      for (let i = 0; i < n / 3; i++) triKey.push(it.key);
      const prev = ranges.get(it.key);
      ranges.set(it.key, prev ? [prev[0], prev[1] + n] : [v0, n]);
      v0 += n;
    }
  }
  if (!all.length) return null;
  const merged = mergeGeometries(all, false)!;
  all.forEach((g) => g.dispose());
  return { mesh: new THREE.Mesh(merged, material), triKey, ranges };
}

function segmentsOf(rings: Pt[][], closed: boolean, z: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const r of rings) {
    const n = r.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = r[i]!;
      const b = r[(i + 1) % n]!;
      pos.push(a[0], a[1], z, b[0], b[1], z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

interface Scene3 {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  groups: Record<'flat' | 'buildings' | 'lines' | 'focus' | 'problems', THREE.Group>;
  buildings: Indexed | null;
  flat: Indexed[];
  render: () => void;
}

function clearGroup(g: THREE.Group) {
  for (const c of [...g.children]) {
    g.remove(c);
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  }
}

export function Map3D({
  r,
  ind,
  style,
  visible,
  highlight,
  bbox,
  onPick,
  hiddenFixTypes,
  onExport,
  children,
}: Map3DProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const s3 = useRef<Scene3 | null>(null);
  const [failed, setFailed] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const tipRef = useRef((k: string) => tipFor(r, ind, k));
  tipRef.current = (k: string) => tipFor(r, ind, k);

  const cx = (bbox.minX + bbox.maxX) / 2;
  const cy = (bbox.minY + bbox.maxY) / 2;
  const size = Math.max(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY, 1);

  const resetView = () => {
    const s = s3.current;
    if (!s) return;
    s.camera.position.set(cx - 0.35 * size, cy - 0.85 * size, 0.65 * size);
    s.controls.target.set(cx, cy, 0);
    s.controls.update();
    s.render();
  };

  // ---- scene setup (once)
  useEffect(() => {
    const wrap = wrapRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.domElement.className = 'map3d-canvas';
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label', t('map3d.label'));
    wrap.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#fbfbf8');
    const camera = new THREE.PerspectiveCamera(40, 1, 1, size * 20);
    camera.up.set(0, 0, 1); // z is up: extrusions grow along z
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    // keyboard: the canvas is focusable and the arrow keys pan
    renderer.domElement.tabIndex = 0;
    controls.listenToKeyEvents(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9a958a, 1.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(cx - size, cy - size * 0.6, size * 1.2);
    sun.target.position.set(cx, cy, 0);
    scene.add(sun, sun.target);
    const groups = {
      problems: new THREE.Group(),
      flat: new THREE.Group(),
      buildings: new THREE.Group(),
      lines: new THREE.Group(),
      focus: new THREE.Group(),
    };
    for (const k of Object.keys(groups) as (keyof typeof groups)[]) {
      groups[k].renderOrder = ORDER[k];
      scene.add(groups[k]);
    }
    const render = () => {
      // near plane proportional to the viewing distance: better depth precision between buildings
      const near = Math.max(0.5, camera.position.distanceTo(controls.target) / 200);
      if (Math.abs(near / camera.near - 1) > 0.05) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
    };
    s3.current = { renderer, scene, camera, controls, groups, buildings: null, flat: [], render };
    controls.addEventListener('change', render);
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    });
    ro.observe(wrap);
    resetView();

    // picking: click (not drag) selects; hover shows a tooltip
    const ray = new THREE.Raycaster();
    const hit = (e: PointerEvent): string | null => {
      const s = s3.current!;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      ray.setFromCamera(ndc, camera);
      const targets = [s.buildings, ...s.flat].filter(
        (x): x is Indexed => !!x && x.mesh.visible && x.mesh.parent?.visible !== false,
      );
      const hits = ray.intersectObjects(
        targets.map((x) => x.mesh),
        false,
      );
      for (const h of hits) {
        const idx = targets.find((x) => x.mesh === h.object);
        if (idx && h.faceIndex !== undefined && h.faceIndex !== null) return idx.triKey[h.faceIndex] ?? null;
      }
      return null;
    };
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => (down = [e.clientX, e.clientY]);
    const onUp = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4)
        pickRef.current(hit(e), e.shiftKey || e.ctrlKey || e.metaKey);
      down = null;
    };
    let pending = false;
    const onMove = (e: PointerEvent) => {
      if (pending || e.buttons) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const k = hit(e);
        const rect = renderer.domElement.getBoundingClientRect();
        setTip(k ? { x: e.clientX - rect.left, y: e.clientY - rect.top, lines: tipRef.current(k) } : null);
      });
    };
    const onLeave = () => setTip(null);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    return () => {
      ro.disconnect();
      controls.dispose();
      Object.values(groups).forEach(clearGroup);
      renderer.dispose();
      renderer.domElement.remove();
      s3.current = null;
    };
  }, []);

  // ---- flat surfaces + outlines + network (colours follow the shared scale)
  useEffect(() => {
    const s = s3.current;
    if (!s) return;
    clearGroup(s.groups.flat);
    clearGroup(s.groups.lines);
    const mat = () =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        ...GROUND,
      });
    const colorOf = (css: string) => new THREE.Color(css);
    const islands = indexedMesh(
      r.islands.map((i) => ({
        key: i.id,
        geoms: shapesOf(i.geom).map((sh) => new THREE.ShapeGeometry(sh)),
        color: colorOf(style.agg === 'island' ? style.fillFor('island', i.id) : BASE_COLOR),
      })),
      mat(),
    );
    const lots =
      style.agg === 'lot'
        ? indexedMesh(
            r.lots.map((l) => ({
              key: l.id,
              geoms: shapesOf(l.geom).map((sh) => new THREE.ShapeGeometry(sh)),
              color: colorOf(style.fillFor('lot', l.id)),
            })),
            mat(),
          )
        : null;
    s.flat = [];
    if (lots) {
      lots.mesh.position.z = Z.lots;
      lots.mesh.name = 'lots';
      lots.mesh.renderOrder = 1; // over the islands
      s.groups.flat.add(lots.mesh);
      s.flat.push(lots);
    }
    if (islands) {
      islands.mesh.position.z = Z.islands;
      islands.mesh.name = 'islands';
      s.groups.flat.add(islands.mesh);
      s.flat.push(islands);
    }
    // lot outlines (islands are fill-only: their edges are the network lines)
    const lotLines = new THREE.LineSegments(
      segmentsOf(
        r.lots.flatMap((l) => l.geom.flat()),
        true,
        Z.outlines,
      ),
      new THREE.LineBasicMaterial({ color: '#4a463b', ...GROUND }),
    );
    lotLines.name = 'lots';
    const net = (kind: 'internal' | 'dangle' | 'external') => {
      const g = segmentsOf(
        r.network.filter((e) => e.kind === kind).map((e) => e.pts),
        false,
        Z.network,
      );
      const line = new THREE.LineSegments(
        g,
        kind === 'external'
          ? new THREE.LineDashedMaterial({ color: NET_COLOR.external, dashSize: 6, gapSize: 4, ...GROUND })
          : new THREE.LineBasicMaterial({ color: NET_COLOR[kind], ...GROUND }),
      );
      if (kind === 'external') line.computeLineDistances();
      line.name = 'network';
      line.renderOrder = 1; // over the lot outlines
      return line;
    };
    s.groups.lines.add(lotLines, net('internal'), net('dangle'), net('external'));
    s.render();
  }, [r, ind, style.agg, style.fillFor]);

  // ---- buildings (rebuilt when heights change)
  useEffect(() => {
    const s = s3.current;
    if (!s) return;
    clearGroup(s.groups.buildings);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    const idx = indexedMesh(
      r.buildings
        .filter((b) => !ind.buildings.get(b.id)?.courtyard)
        .map((b) => {
          const h = Math.max(0.2, ind.buildings.get(b.id)?.height ?? 0);
          return {
            key: b.id,
            geoms: shapesOf(b.geom).map(
              (sh) => new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 1 }),
            ),
            color: BUILDING_COLOR,
          };
        }),
      material,
    );
    s.buildings = idx;
    if (idx) {
      idx.mesh.name = 'buildings';
      idx.mesh.position.z = Z.lots + 0.02;
      s.groups.buildings.add(idx.mesh);
    }
    s.render();
  }, [r, ind]);

  // ---- Problems markers: round points of fixed screen size, drawn on top (never hidden by buildings)
  useEffect(() => {
    const s = s3.current;
    if (!s) return;
    clearGroup(s.groups.problems);
    const fixes = r.fixes.filter((f) => f.at && !hiddenFixTypes.includes(f.type));
    if (fixes.length) {
      const pos = new Float32Array(fixes.length * 3);
      const col = new Float32Array(fixes.length * 3);
      fixes.forEach((f, i) => {
        pos.set([f.at![0], f.at![1], Z.focus + 0.5], i * 3);
        new THREE.Color(SEVERITY_COLOR[f.severity]).toArray(col, i * 3);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(
        g,
        new THREE.PointsMaterial({
          size: 11,
          sizeAttenuation: false,
          vertexColors: true,
          map: dotTexture(),
          alphaTest: 0.5,
          depthTest: false,
          transparent: true,
        }),
      );
      pts.renderOrder = 10;
      pts.name = 'problems';
      pts.visible = visible.problems !== false;
      s.groups.problems.add(pts);
    }
    s.render();
  }, [r, hiddenFixTypes.join(',')]);

  // ---- selection highlight + visibility
  useEffect(() => {
    const s = s3.current;
    if (!s) return;
    const sel = new Set(highlight);
    if (s.buildings) {
      const col = s.buildings.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      for (const [k, [a, n]] of s.buildings.ranges) {
        const c = sel.has(k) ? SELECTED_COLOR : BUILDING_COLOR;
        for (let i = a; i < a + n; i++) col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    }
    clearGroup(s.groups.focus);
    const focus = [...r.lots, ...r.islands].filter((f) => sel.has(f.id));
    if (focus.length) {
      const g = segmentsOf(
        focus.flatMap((f) => f.geom.flat()),
        true,
        Z.focus,
      );
      s.groups.focus.add(
        new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#ffd400', ...GROUND })),
      );
    }
    for (const g of [s.groups.flat, s.groups.lines, s.groups.buildings, s.groups.problems])
      for (const c of g.children) c.visible = visible[c.name] !== false;
    s.render();
  }, [highlight, visible, r, ind, style.agg, style.fillFor]);

  if (failed) return <div class="map-wrap map3d-fail">{t('map3d.noWebgl')}</div>;
  return (
    <div class="map-wrap map3d" ref={wrapRef}>
      <div class="map-controls">
        <button class="btn" onClick={resetView}>
          {t('map3d.reset')}
        </button>
        {onExport && (
          <button
            class="btn"
            title={t('map.exportPng')}
            onClick={() => {
              const s = s3.current;
              if (!s) return;
              s.render();
              onExport(s.renderer.domElement);
            }}
          >
            PNG
          </button>
        )}
      </div>
      <p class="map-hint small muted">{t('map3d.hint')}</p>
      {children}
      {tip && (
        <div class="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
          {tip.lines.map((l, i) => (i === 0 ? <strong key={i}>{l}</strong> : <div key={i}>{l}</div>))}
        </div>
      )}
    </div>
  );
}
