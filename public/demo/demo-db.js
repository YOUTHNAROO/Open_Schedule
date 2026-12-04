/**
 * 데모용 인메모리 DB — public/js/supabase.js 를 대체한다(import map 으로 치환).
 *
 * 목적: demo.youthnaroo.xyz 에서 운영 Supabase 를 전혀 건드리지 않고,
 * 실제 페이지와 똑같은 화면·기능을 보여준다. 모든 쓰기는 브라우저 메모리에만 남고
 * 새로고침하면 초기 샘플로 돌아간다.
 *
 * 본체 supabase.js 의 공개 API(supabase / subscribeTable / dbInsert / dbUpsert /
 * dbUpdate / dbDelete / dbGet / dbGetMany / dbRpc)를 동일한 시그니처로 구현한다.
 */
import { seedTables } from './demo-seed.js';

// ── 인메모리 테이블 ──────────────────────────────────────────────
const TABLES = seedTables();
function rowsOf(table) { return (TABLES[table] ||= []); }

let _idSeq = 1000;
function nextId() { return 'demo-' + (++_idSeq); }

// ── 변경 알림(리얼타임 채널 대체) ────────────────────────────────
// supabase.channel(...).on('postgres_changes', {table}, cb) 를 흉내낸다.
const listeners = new Map(); // table -> Set<fn>
function emit(table) {
  (listeners.get(table) || new Set()).forEach(fn => {
    // 실제 리얼타임처럼 비동기로 전달(동기 재진입 방지)
    setTimeout(() => { try { fn(); } catch {} }, 0);
  });
}
function onTable(table, fn) {
  if (!listeners.has(table)) listeners.set(table, new Set());
  listeners.get(table).add(fn);
  return () => listeners.get(table)?.delete(fn);
}

// ── 필터 적용 ────────────────────────────────────────────────────
function applyFilters(rows, filters) {
  return rows.filter(r => filters.every(f => {
    const v = r[f.col];
    if (f.op === 'eq') return String(v) === String(f.val);
    if (f.op === 'neq') return String(v) !== String(f.val);
    if (f.op === 'in') return (f.val || []).map(String).includes(String(v));
    return true;
  }));
}

function clone(x) {
  return x == null ? x : JSON.parse(JSON.stringify(x));
}

/**
 * supabase-js 의 쿼리 빌더 대체.
 * thenable 이라 `await q` / `q.then(...)` 모두 동작하고,
 * .eq().order().limit().single() 체이닝도 원본과 같게 받는다.
 */
class Query {
  constructor(table, mode, payload) {
    this.table = table;
    this.mode = mode;             // 'select' | 'insert' | 'update' | 'delete' | 'upsert'
    this.payload = payload;
    this.filters = [];
    this._order = null;
    this._limit = null;
    this._single = false;
    this._onConflict = null;
  }
  select() { if (this.mode === 'select') return this; this._returning = true; return this; }
  eq(col, val) { this.filters.push({ op: 'eq', col, val }); return this; }
  neq(col, val) { this.filters.push({ op: 'neq', col, val }); return this; }
  in(col, val) { this.filters.push({ op: 'in', col, val }); return this; }
  order(col, opts = {}) { this._order = { col, asc: opts.ascending !== false }; return this; }
  limit(n) { this._limit = n; return this; }
  single() { this._single = true; return this; }
  maybeSingle() { this._single = true; return this; }

  _run() {
    const rows = rowsOf(this.table);
    try {
      if (this.mode === 'select') {
        let out = applyFilters(rows, this.filters);
        if (this._order) {
          const { col, asc } = this._order;
          out = [...out].sort((a, b) => {
            const av = a[col], bv = b[col];
            if (av === bv) return 0;
            return (av > bv ? 1 : -1) * (asc ? 1 : -1);
          });
        }
        if (this._limit != null) out = out.slice(0, this._limit);
        if (this._single) {
          // supabase 는 0행이면 PGRST116 에러를 준다 — 호출부가 이 코드를 분기하므로 그대로 흉내낸다.
          if (!out.length) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
          return { data: clone(out[0]), error: null };
        }
        return { data: clone(out), error: null };
      }

      if (this.mode === 'insert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const created = list.map(r => {
          const row = { id: r.id || nextId(), created_at: new Date().toISOString(), ...r };
          rows.push(row);
          return row;
        });
        emit(this.table);
        return { data: this._single ? clone(created[0]) : clone(created), error: null };
      }

      if (this.mode === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const key = this._onConflict || 'id';
        const out = list.map(r => {
          const i = rows.findIndex(x => String(x[key]) === String(r[key]));
          if (i >= 0) { rows[i] = { ...rows[i], ...r }; return rows[i]; }
          const row = { id: r.id || nextId(), created_at: new Date().toISOString(), ...r };
          rows.push(row);
          return row;
        });
        emit(this.table);
        return { data: this._single ? clone(out[0]) : clone(out), error: null };
      }

      if (this.mode === 'update') {
        const hits = applyFilters(rows, this.filters);
        hits.forEach(r => Object.assign(r, this.payload, { updated_at: new Date().toISOString() }));
        emit(this.table);
        return { data: this._single ? clone(hits[0] || null) : clone(hits), error: null };
      }

      if (this.mode === 'delete') {
        const hits = new Set(applyFilters(rows, this.filters));
        const kept = rows.filter(r => !hits.has(r));
        TABLES[this.table] = kept;
        emit(this.table);
        return { data: null, error: null };
      }
    } catch (e) {
      return { data: null, error: { message: e.message } };
    }
    return { data: null, error: null };
  }

  then(onFulfilled, onRejected) {
    return Promise.resolve(this._run()).then(onFulfilled, onRejected);
  }
  catch(fn) { return this.then(undefined, fn); }
  finally(fn) { return this.then(v => { fn(); return v; }, e => { fn(); throw e; }); }
}

// ── supabase 클라이언트 대체 ─────────────────────────────────────
const supabase = {
  from(table) {
    return {
      select: () => new Query(table, 'select'),
      insert: (row) => { const q = new Query(table, 'insert', row); return q; },
      upsert: (row, opts = {}) => { const q = new Query(table, 'upsert', row); q._onConflict = opts.onConflict || 'id'; return q; },
      update: (patch) => new Query(table, 'update', patch),
      delete: () => new Query(table, 'delete'),
    };
  },
  channel(name) {
    const offs = [];
    const ch = {
      _name: name,
      on(_evt, opts, cb) { offs.push(onTable(opts.table, cb)); return ch; },
      subscribe() { return ch; },
      _teardown() { offs.forEach(f => f()); offs.length = 0; },
    };
    return ch;
  },
  removeChannel(ch) { try { ch?._teardown?.(); } catch {} },
};

// ── 본체 supabase.js 와 동일한 헬퍼 ──────────────────────────────
function subscribeTable(table, filter, callback) {
  const off = onTable(table, async () => callback(await fetchAll(table, filter)));
  fetchAll(table, filter).then(callback);
  return off;
}

async function fetchAll(table, filter) {
  let q = supabase.from(table).select('*');
  if (filter) q = q.eq(filter.column, filter.value);
  const { data } = await q.order('created_at', { ascending: true }).limit(1000);
  return data || [];
}

async function dbInsert(table, row) {
  const { data, error } = await supabase.from(table).insert(row).select().single();
  if (error) throw error;
  return data;
}

async function dbUpsert(table, row, onConflict) {
  const { data, error } = await supabase.from(table).upsert(row, onConflict ? { onConflict } : {}).select().single();
  if (error) throw error;
  return data;
}

async function dbUpdate(table, match, updates) {
  let q = supabase.from(table).update(updates);
  for (const [col, val] of Object.entries(match)) q = q.eq(col, val);
  const { error } = await q;
  if (error) throw error;
}

async function dbDelete(table, match) {
  let q = supabase.from(table).delete();
  for (const [col, val] of Object.entries(match)) q = q.eq(col, val);
  const { error } = await q;
  if (error) throw error;
}

async function dbGet(table, match) {
  let q = supabase.from(table).select('*');
  for (const [col, val] of Object.entries(match)) q = q.eq(col, val);
  const { data, error } = await q.single();
  if (error && error.code !== 'PGRST116') throw error;
  return data || null;
}

async function dbGetMany(table, match, opts = {}) {
  let q = supabase.from(table).select('*');
  for (const [col, val] of Object.entries(match)) q = q.eq(col, val);
  if (opts.orderBy) q = q.order(opts.orderBy, { ascending: opts.asc ?? true });
  if (opts.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// 본체 dbRpc 대체. 데모는 브라우저 한 곳의 메모리라 경합이 없으므로
// reserve_slot(선착순 예약) 만 '조회 후 삽입' 으로 흉내낸다.
async function dbRpc(fn, args = {}) {
  if (fn === 'reserve_slot') {
    const row = args.p_row || {};
    const taken = rowsOf('reservations').some(r => r.week_id === row.week_id && r.day_id === row.day_id && r.key === row.key);
    if (taken) return { ok: false, reason: 'taken' };
    const created = await dbInsert('reservations', row);
    return { ok: true, id: created.id };
  }
  throw new Error(`demo: 지원하지 않는 rpc ${fn}`);
}

export {
  supabase, subscribeTable, fetchAll,
  dbInsert, dbUpsert, dbUpdate, dbDelete, dbGet, dbGetMany, dbRpc,
};
