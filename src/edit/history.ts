// Undo/redo for height edits. Each operation is a batch (one value applied to many buildings).
import type { HeightEntry, Heights } from '../indicators/compute';

interface Change {
  id: string;
  before: HeightEntry | undefined;
  after: HeightEntry | undefined;
}

export class HeightHistory {
  private undoStack: Change[][] = [];
  private redoStack: Change[][] = [];

  constructor(
    public heights: Heights = {},
    private limit = 200,
  ) {}

  /** Apply `entry` (or clear with undefined) to all ids; returns the new heights object. */
  apply(ids: string[], entry: HeightEntry | undefined): Heights {
    return this.applyMany(ids.map((id) => [id, entry]));
  }

  /** Apply several values at once (e.g. a CSV import) as a single undoable step. */
  applyMany(items: [string, HeightEntry | undefined][]): Heights {
    const batch: Change[] = [];
    const next = { ...this.heights };
    for (const [id, after] of items) {
      const before = next[id];
      if (before?.mode === after?.mode && before?.value === after?.value) continue;
      batch.push({ id, before, after });
      if (after) next[id] = after;
      else delete next[id];
    }
    if (batch.length) {
      this.undoStack.push(batch);
      if (this.undoStack.length > this.limit) this.undoStack.shift();
      this.redoStack = [];
      this.heights = next;
    }
    return this.heights;
  }

  private replay(batch: Change[], dir: 'before' | 'after'): Heights {
    const next = { ...this.heights };
    for (const c of batch) {
      const v = c[dir];
      if (v) next[c.id] = v;
      else delete next[c.id];
    }
    this.heights = next;
    return next;
  }

  undo(): Heights {
    const b = this.undoStack.pop();
    if (!b) return this.heights;
    this.redoStack.push(b);
    return this.replay(b, 'before');
  }

  redo(): Heights {
    const b = this.redoStack.pop();
    if (!b) return this.heights;
    this.undoStack.push(b);
    return this.replay(b, 'after');
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** Replace everything (e.g. project load) and forget the history. */
  reset(h: Heights) {
    this.heights = { ...h };
    this.undoStack = [];
    this.redoStack = [];
  }
}
