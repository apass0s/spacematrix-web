// Low-level DXF (ASCII) reader: text → group-code pairs → sections, header, blocks, entities.

export interface Pair {
  c: number;
  v: string;
}

export interface RawEntity {
  type: string;
  pairs: Pair[];
  /** Sub-entities: VERTEX records of a POLYLINE (ATTRIBs of an INSERT are dropped). */
  children: RawEntity[];
}

export interface RawBlock {
  name: string;
  base: [number, number];
  entities: RawEntity[];
}

export interface RawDxf {
  header: Record<string, string[]>;
  blocks: Map<string, RawBlock>;
  entities: RawEntity[];
  hasEntities: boolean;
}

/**
 * Decode bytes. Files before AC1021 (R2007) use the code page in $DWGCODEPAGE (almost always ANSI_1252);
 * R2007+ are UTF-8. Binary DXF is rejected.
 */
export function decodeDxf(bytes: Uint8Array): string {
  const sentinel = 'AutoCAD Binary DXF';
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  if (head.startsWith(sentinel)) throw new DxfError('error.binaryDxf');
  const m = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(head);
  const ver = m?.[1] ?? 'AC1009';
  if (ver >= 'AC1021') return new TextDecoder('utf-8').decode(bytes);
  return new TextDecoder('windows-1252').decode(bytes);
}

export class DxfError extends Error {
  constructor(
    public code: string,
    public params?: Record<string, string | number>,
  ) {
    super(code);
  }
}

export function tokenize(text: string): Pair[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const c = parseInt(lines[i]!.trim(), 10);
    if (Number.isNaN(c)) {
      // tolerate a trailing blank line; anything else is malformed
      if (lines[i]!.trim() === '' && i >= lines.length - 2) break;
      throw new DxfError('error.malformedDxf', { line: i + 1 });
    }
    out.push({ c, v: lines[i + 1]!.trim() });
  }
  return out;
}

function splitSections(pairs: Pair[]): Map<string, Pair[]> {
  const out = new Map<string, Pair[]>();
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i]!;
    if (p.c === 0 && p.v === 'SECTION' && pairs[i + 1]?.c === 2) {
      const name = pairs[i + 1]!.v;
      let j = i + 2;
      while (j < pairs.length && !(pairs[j]!.c === 0 && pairs[j]!.v === 'ENDSEC')) j++;
      out.set(name, pairs.slice(i + 2, j));
      i = j;
    }
  }
  return out;
}

function parseHeader(pairs: Pair[] | undefined): Record<string, string[]> {
  const h: Record<string, string[]> = {};
  let key: string | null = null;
  for (const { c, v } of pairs ?? []) {
    if (c === 9) {
      key = v;
      h[key] = [];
    } else if (key) h[key]!.push(v);
  }
  return h;
}

/** Group pairs into entities; attach VERTEX records to POLYLINE and drop ATTRIB records. */
export function groupEntities(pairs: Pair[]): RawEntity[] {
  const flat: RawEntity[] = [];
  let cur: RawEntity | null = null;
  for (const p of pairs) {
    if (p.c === 0) {
      cur = { type: p.v, pairs: [], children: [] };
      flat.push(cur);
    } else cur?.pairs.push(p);
  }
  const out: RawEntity[] = [];
  let parent: RawEntity | null = null;
  for (const e of flat) {
    if (parent) {
      if (e.type === 'SEQEND') {
        parent = null;
        continue;
      }
      if (e.type === 'VERTEX' || e.type === 'ATTRIB') {
        if (e.type === 'VERTEX') parent.children.push(e);
        continue;
      }
      parent = null; // malformed: missing SEQEND
    }
    out.push(e);
    if (e.type === 'POLYLINE') parent = e;
    else if (e.type === 'INSERT' && num(e, 66, 0) === 1) parent = e;
  }
  return out;
}

function parseBlocks(pairs: Pair[] | undefined): Map<string, RawBlock> {
  const blocks = new Map<string, RawBlock>();
  if (!pairs) return blocks;
  const ents = groupEntities(pairs);
  let cur: RawBlock | null = null;
  for (const e of ents) {
    if (e.type === 'BLOCK') {
      cur = { name: str(e, 2, ''), base: [num(e, 10, 0), num(e, 20, 0)], entities: [] };
      blocks.set(cur.name, cur);
    } else if (e.type === 'ENDBLK') cur = null;
    else cur?.entities.push(e);
  }
  return blocks;
}

export function readDxf(text: string): RawDxf {
  const pairs = tokenize(text);
  const sections = splitSections(pairs);
  const ents = sections.get('ENTITIES');
  return {
    header: parseHeader(sections.get('HEADER')),
    blocks: parseBlocks(sections.get('BLOCKS')),
    entities: ents ? groupEntities(ents).filter((e) => e.type !== 'ENDSEC') : [],
    hasEntities: ents !== undefined,
  };
}

// ---- helpers to read the first value of a group code ----
export function num(e: RawEntity, code: number, dflt: number): number {
  for (const p of e.pairs) if (p.c === code) return parseFloat(p.v);
  return dflt;
}
export function str(e: RawEntity, code: number, dflt: string): string {
  for (const p of e.pairs) if (p.c === code) return p.v;
  return dflt;
}
