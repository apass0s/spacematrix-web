// Numeric input that lets the user type freely. While typing, valid in-range values are applied
// immediately; out-of-range or partial values (e.g. "6" on the way to "600" when the minimum is 10)
// are kept as typed and only clamped when the field is left or Enter is pressed. Clamping on every
// keystroke made "600" impossible to type (the field turned "6" into "10").
import { useState } from 'preact/hooks';

export interface NumberFieldProps {
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Round to whole numbers. */
  integer?: boolean;
  /** An empty field is a valid value (null), e.g. "automatic". */
  allowEmpty?: boolean;
  id?: string;
  class?: string;
  disabled?: boolean;
  placeholder?: string;
  'aria-label'?: string;
}

export function parseNumber(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : NaN;
}

export function clampNumber(v: number, min?: number, max?: number, integer?: boolean): number {
  let x = integer ? Math.round(v) : v;
  if (min !== undefined) x = Math.max(min, x);
  if (max !== undefined) x = Math.min(max, x);
  return x;
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  step,
  integer,
  allowEmpty,
  ...rest
}: NumberFieldProps) {
  const [text, setText] = useState<string | null>(null); // null = not editing: show the value
  const inRange = (v: number) =>
    (min === undefined || v >= min) && (max === undefined || v <= max) && (!integer || Number.isInteger(v));
  const commit = () => {
    if (text === null) return;
    const v = parseNumber(text);
    if (v === null) {
      if (allowEmpty) onChange(null);
    } else if (!Number.isNaN(v)) onChange(clampNumber(v, min, max, integer));
    setText(null);
  };
  return (
    <input
      type="number"
      {...rest}
      min={min}
      max={max}
      step={step}
      value={text ?? (value === null ? '' : String(value))}
      onInput={(e) => {
        const s = (e.currentTarget as HTMLInputElement).value;
        setText(s);
        const v = parseNumber(s);
        if (v === null) {
          if (allowEmpty) onChange(null);
        } else if (!Number.isNaN(v) && inRange(v)) onChange(v);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
    />
  );
}
