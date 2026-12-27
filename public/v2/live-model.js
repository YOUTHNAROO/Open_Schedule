import { bounds, intersects } from './model.js';

export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}
export const pageId = (book, i = book.index) =>
  book.week
    ? 'week-' + book.week + '-' + i
    : book.tab != null
      ? 'tab-' + book.tab
      : book.monthId
        ? 'month-' + book.monthId
        : null;

function different(base, page) {
  const edits = [];
  for (const field of ['cells', 'merges', 'widths', 'heights']) {
    const a = base[field] || {},
      b = page[field] || {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (same(a[k], b[k])) continue;
      edits.push({ id: field + ':' + k, field, k });
    }
  }
  return edits;
}
function copyEntry(dest, source, { field, k }) {
  if (Object.hasOwn(source[field] || {}, k)) (dest[field] ??= {})[k] = source[field][k];
  else if (dest[field]) {
    delete dest[field][k];
    if (!Object.keys(dest[field]).length) delete dest[field];
  }
}
function extent(key, base, page) {
  const a = base.merges?.[key] || [1, 1],
    b = page.merges?.[key] || [1, 1];
  return bounds(key, [Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
}
// An operation touching a merged region cannot be split across viewers. Treat
// the span and its covered cells as a unit, including cells cleared by a merge.
export function rebasePage(base, local, remote, previous = []) {
  const mine = different(base, local),
    others = different(base, remote);
  const a = new Map(mine.map((e) => [e.id, e])),
    b = new Map(others.map((e) => [e.id, e]));
  const conflicts = new Map(previous.map((e) => [e.id, e]));
  for (const e of mine)
    if (b.has(e.id) && !same(local[e.field]?.[e.k], remote[e.field]?.[e.k])) conflicts.set(e.id, e);
  const areas = [];
  for (const [edits, own, other] of [
    [mine, local, others],
    [others, remote, mine],
  ]) {
    for (const m of edits) {
      if (m.field !== 'merges') continue;
      const box = extent(m.k, base, own);
      areas.push({ box, m });
      if (a.has(m.id) && b.has(m.id) && same(local.merges?.[m.k], remote.merges?.[m.k])) continue;
      for (const e of other) {
        if (e.field !== 'cells' && e.field !== 'merges') continue;
        const target =
          e.field === 'merges' ? extent(e.k, base, own === local ? remote : local) : bounds(e.k, [1, 1]);
        if (intersects(box, target)) {
          conflicts.set(e.id, e);
          conflicts.set(m.id, m);
        }
      }
    }
  }
  const result = structuredClone(remote);
  for (const e of mine) copyEntry(result, local, e);
  if (conflicts.size) {
    for (const { box, m } of areas)
      if (conflicts.has(m.id)) {
        for (const e of [...mine, ...others]) {
          if (e.field === 'cells' && intersects(box, bounds(e.k, [1, 1]))) conflicts.set(e.id, e);
        }
      }
    for (const e of conflicts.values()) copyEntry(result, local, e);
  }
  return {
    result,
    conflicts: [...conflicts.values()].filter(
      ({ field, k }) => !same(result[field]?.[k], remote[field]?.[k]),
    ),
  };
}

// One in-flight exchange per session. Staged snapshots are immutable. An ACK
// marks only what was sent, even if the user kept typing while it travelled.
export class SharedDraft {
  revision = 0;
  base = {};
  local = {};
  conflicts = {};
  read(id) {
    return this.local[id] ?? this.base[id];
  }
  stage(id, value) {
    if (same(this.base[id] || {}, value)) {
      delete this.local[id];
      delete this.conflicts[id];
    } else this.local[id] = value;
  }
  writes() {
    return Object.fromEntries(
      Object.entries(this.local)
        .filter(([id]) => !this.conflicts[id])
        .slice(0, 16),
    );
  }
  receive({ rev, pages, accepted }, sent) {
    const changed = [];
    for (const [id, theirs] of Object.entries(pages)) {
      const base = this.base[id] || {},
        current = this.read(id) || {};
      const own = accepted && Object.hasOwn(sent, id);
      const { result, conflicts } = own
        ? { result: current, conflicts: [] }
        : !this.local[id]
          ? { result: theirs, conflicts: [] }
          : rebasePage(base, current, theirs, this.conflicts[id]);
      if (!same(current, result)) changed.push(id);
      this.base[id] = theirs;
      if (conflicts.length) this.conflicts[id] = conflicts;
      else delete this.conflicts[id];
      this.stage(id, result);
    }
    this.revision = rev;
    return changed;
  }
  resolve(id, useMine) {
    const value = structuredClone(this.local[id]);
    if (!useMine) for (const e of this.conflicts[id]) copyEntry(value, this.base[id], e);
    delete this.conflicts[id];
    this.stage(id, value);
  }
  get dirty() {
    return !!Object.keys(this.local).length;
  }
  recovery() {
    const base = Object.fromEntries(Object.keys(this.local).map((k) => [k, this.base[k] || {}]));
    return { base, local: this.local, conflicts: this.conflicts };
  }
}
