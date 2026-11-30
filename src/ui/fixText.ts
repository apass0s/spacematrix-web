import type { Fix } from '../clean/report';
import { fmt, t } from '../i18n';

/** Format a quantity in the fix's unit. */
export function qty(v: number | undefined, unit: Fix['unit']): string {
  if (v === undefined) return '—';
  if (unit === 'm2') return `${fmt(v, 2)} m²`;
  if (unit === 'm') return `${fmt(v, 3)} m`;
  if (unit === 'n') return fmt(v, 0);
  return fmt(v, 2);
}

/** One-line description of a fix, e.g. "Lot overlap resolved: L012 −1.23 m² (to L013)". */
export function fixText(f: Fix): string {
  const d = f.detail ?? {};
  const params: Record<string, string | number> = {
    id: f.targetId ?? (f.src !== null ? `#${f.src + 1}` : '—'),
    before: qty(f.before, f.unit),
    after: qty(f.after, f.unit),
    delta: qty(f.delta, f.unit),
    other: String(d.other ?? '—'),
    lot: String(d.lot ?? '—'),
    share: typeof d.share === 'number' ? fmt(d.share, 1) : '—',
    iou: typeof d.iou === 'number' ? fmt(d.iou, 3) : '—',
  };
  return t(`fixmsg.${f.type}`, params);
}

export const SEVERITY_COLOR: Record<Fix['severity'], string> = {
  fix: '#e07b00',
  warn: '#c62828',
  info: '#1f6fb2',
};
