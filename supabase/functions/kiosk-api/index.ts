// Supabase Edge Function: kiosk-api
// 마포청소년센터 유스나루 공간 예약 시스템 — 키오스크용 REST API + Webhook 발송 엔진 v1.0
//
// 배포 명령어:
//   supabase functions deploy kiosk-api --no-verify-jwt
//
// 선택 시크릿 (미설정 시 Supabase 기본 주입 환경변수 사용):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (또는 SERVICE_ROLE_KEY)
//   FIREBASE_API_KEY (관리자 페이지 Firebase ID 토큰 검증용, admin-auth와 공유)
//   KIOSK_MASTER_API_KEY (선택: 초기 테스트용 마스터 API 키)
//   KIOSK_INTERNAL_SECRET (선택: Apps Script 내부 웹훅 호출 시 인증 토큰)

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  Deno.env.get('SERVICE_ROLE_KEY') ||
  Deno.env.get('SUPABASE_ANON_KEY') ||
  '';
const FIREBASE_API_KEY = Deno.env.get('FIREBASE_API_KEY') || '';
const MASTER_API_KEY = Deno.env.get('KIOSK_MASTER_API_KEY') || '';
const INTERNAL_SECRET = Deno.env.get('KIOSK_INTERNAL_SECRET') || 'youthnaroo_secret_token_2026';

const API_VERSION = '1.0.0';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-api-key, x-firebase-token, x-internal-secret, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
};

// ── 유스나루 공간/시간 마스터 데이터 (constants.js와 동일 계약) ───────────────
const HOURS = [
  '09:00', '10:00', '11:00', '12:00', '13:00', '14:00',
  '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00',
];

const FLOORS = [
  { id: 'f3', label: '3층', rooms: ['체육관'] },
  { id: 'b1', label: '지하 1층', rooms: ['건강나루', '피아노나루', '소리나루'] },
  { id: 'f1-program', label: '1층 프로그램실', rooms: ['상상나루', '생각나루', '창의나루', '세미나실', '키움나루', '사랑나루', '나루지기', '멀티미디어'] },
  { id: 'f1-comma', label: '1층 콤마', rooms: ['콤마', '콤마 스튜디오'] },
  { id: 'happy-school', label: '행복동행학교', rooms: ['링키', '행복나루', '동행나루'] },
  { id: 'after-school', label: '방과후아카데미', rooms: ['신나루', '빛나루'] },
  { id: 'f2-media', label: '2층 방송문화콘텐츠공작소', rooms: ['미디어나루', '방송나루', '스튜디오M', '스튜디오H'] },
];

const ALL_ROOMS = FLOORS.flatMap((f) => f.rooms);

const ROOM_DEPT_MAP: Record<string, { dept: string; manager: string; homepageLinked?: boolean }> = {
  '체육관': { dept: '생활체육팀', manager: '김동진' },
  '건강나루': { dept: '생활체육팀', manager: '김동진', homepageLinked: true },
  '신나루': { dept: '방과후아카데미', manager: '이순지' },
  '빛나루': { dept: '방과후아카데미', manager: '이순지' },
  '미디어나루': { dept: '특화사업팀', manager: '정호용' },
  '방송나루': { dept: '특화사업팀', manager: '정호용' },
  '스튜디오M': { dept: '특화사업팀', manager: '정호용' },
  '스튜디오H': { dept: '특화사업팀', manager: '정호용' },
  '나루지기': { dept: '청소년종합지원팀', manager: '김은태' },
  '멀티미디어': { dept: '청소년종합지원팀', manager: '김은태' },
  '콤마': { dept: '청소년종합지원팀', manager: '김은태' },
  '콤마 스튜디오': { dept: '청소년종합지원팀', manager: '김은태', homepageLinked: true },
  '링키': { dept: '청소년종합지원팀', manager: '김은태' },
  '행복나루': { dept: '청소년종합지원팀', manager: '김은태' },
  '동행나루': { dept: '청소년종합지원팀', manager: '김은태' },
  '피아노나루': { dept: '평생학습팀', manager: '장지혜' },
  '소리나루': { dept: '평생학습팀', manager: '장지혜', homepageLinked: true },
  '상상나루': { dept: '평생학습팀', manager: '장지혜' },
  '생각나루': { dept: '평생학습팀', manager: '장지혜' },
  '창의나루': { dept: '평생학습팀', manager: '장지혜' },
  '세미나실': { dept: '평생학습팀', manager: '장지혜' },
  '키움나루': { dept: '평생학습팀', manager: '장지혜' },
  '사랑나루': { dept: '평생학습팀', manager: '장지혜' },
};

const DAY_INDEX_TO_ID = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_ID_TO_KOR: Record<string, { short: string; full: string }> = {
  mon: { short: '월', full: '월요일' },
  tue: { short: '화', full: '화요일' },
  wed: { short: '수', full: '수요일' },
  thu: { short: '목', full: '목요일' },
  fri: { short: '금', full: '금요일' },
  sat: { short: '토', full: '토요일' },
  sun: { short: '일', full: '일요일' },
};

const VALID_WEBHOOK_EVENTS = [
  'reservation.created',
  'reservation.updated',
  'reservation.cancelled',
  'reservation.approved',
  'reservation.checkin',
  'schedule.changed',
  'block.changed',
  'webhook.test',
  '*',
];

// ── 인메모리 슬라이딩 윈도우 Rate Limiter (인스턴스 단위 1분) ─────────────────
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(bucketKey: string, limitPerMin: number): { ok: boolean; remaining: number } {
  const now = Date.now();
  const cutoff = now - 60_000;
  const arr = (rateBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  if (arr.length >= limitPerMin) {
    rateBuckets.set(bucketKey, arr);
    return { ok: false, remaining: 0 };
  }
  arr.push(now);
  rateBuckets.set(bucketKey, arr);
  return { ok: true, remaining: Math.max(0, limitPerMin - arr.length) };
}

// ── 응답 / 암호화 / 날짜 유틸리티 ────────────────────────────────────────────
function jsonRes(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function errRes(code: string, message: string, status = 400, details?: unknown): Response {
  return jsonRes(
    {
      ok: false,
      error: { code, message, ...(details !== undefined ? { details } : {}) },
    },
    status,
  );
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomToken(prefix: string, byteLen = 24): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}${hex}`;
}

function getKstNow(): { isoDate: string; isoTimestamp: string; currentHour: string; hourNum: number } {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  const hh = kst.getUTCHours();
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  const ss = String(kst.getUTCSeconds()).padStart(2, '0');
  return {
    isoDate: `${y}-${m}-${d}`,
    isoTimestamp: `${y}-${m}-${d}T${String(hh).padStart(2, '0')}:${mm}:${ss}+09:00`,
    currentHour: `${String(hh).padStart(2, '0')}:00`,
    hourNum: hh,
  };
}

function getWeekId(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function parseIsoDateMeta(isoDate: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, da));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== da) return null;
  const dow = dt.getUTCDay();
  const dayId = DAY_INDEX_TO_ID[dow];
  const kor = DAY_ID_TO_KOR[dayId];
  return {
    date: isoDate,
    year: y,
    month: mo,
    day: da,
    monthKey: `${y}-${String(mo).padStart(2, '0')}`,
    monthTab: `${y}년 ${mo}월`,
    weekId: getWeekId(dt),
    dayId,
    dayShort: kor.short,
    dayFull: kor.full,
    dateStr: `${mo}/${da}(${kor.short})`,
  };
}

function weekDayToIsoDate(weekId: string, dayId: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(weekId || ''));
  if (!m) return '';
  const year = Number(m[1]);
  const week = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const monday = new Date(jan4.getTime() + ((week - 1) * 7 - (jan4Day - 1)) * 86400000);
  const offsets: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
  const off = offsets[dayId];
  if (off === undefined) return '';
  const target = new Date(monday.getTime() + off * 86400000);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
}

function expandHourRange(startHour: string, endHour: string): string[] {
  const s = HOURS.indexOf(startHour);
  if (s === -1) return [];
  if (!endHour) return [HOURS[s]];
  if (endHour === '22:00') return HOURS.slice(s);
  const e = HOURS.indexOf(endHour);
  if (e === -1 || e <= s) return [];
  return HOURS.slice(s, e);
}

function nextHourLabel(hour: string): string {
  const idx = HOURS.indexOf(hour);
  if (idx === -1) return '';
  return idx + 1 < HOURS.length ? HOURS[idx + 1] : '22:00';
}

function normalizeRoom(raw: string): string {
  const compact = String(raw || '').replace(/\s+/g, '').trim();
  return ALL_ROOMS.find((r) => r.replace(/\s+/g, '') === compact) || '';
}

function slotKey(hour: string, room: string): string {
  return `${hour}-${room}`.replace(/\//g, '_');
}

// ── Supabase REST 헬퍼 ──────────────────────────────────────────────────────
function sbHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: SB_SERVICE_KEY,
    Authorization: `Bearer ${SB_SERVICE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function sbFetch(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...sbHeaders(), ...(init.headers as Record<string, string> || {}) },
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { ok: res.ok, status: res.status, data: json };
}

// ── 인증: API Key 또는 관리자 Firebase ID 토큰 ──────────────────────────────
interface AuthContext {
  type: 'api_key' | 'firebase_admin' | 'firebase_user' | 'internal';
  actorName: string;
  actorId: string;
  kioskId: string;
  scopes: string[];
  rateLimit: number;
}

async function authenticate(req: Request, allowNormalFirebaseUser = false): Promise<AuthContext | null> {
  const xApiKey = req.headers.get('x-api-key')?.trim() || '';
  const authHeader = req.headers.get('authorization')?.trim() || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const firebaseTokenHeader = req.headers.get('x-firebase-token')?.trim() || '';
  const internalSecret = req.headers.get('x-internal-secret')?.trim() || '';

  // 1) 내부 시크릿 (Apps Script / 서버 간 호출)
  if (internalSecret && INTERNAL_SECRET && internalSecret === INTERNAL_SECRET) {
    return {
      type: 'internal',
      actorName: 'internal_system',
      actorId: 'internal_system',
      kioskId: '',
      scopes: ['*'],
      rateLimit: 600,
    };
  }

  // 2) API 키 (X-API-Key 또는 Authorization: Bearer yn_...)
  const candidateKey = xApiKey || (bearer.startsWith('yn_') ? bearer : '');
  if (candidateKey) {
    if (MASTER_API_KEY && candidateKey === MASTER_API_KEY) {
      return {
        type: 'api_key',
        actorName: 'master_api_key',
        actorId: 'master_api_key',
        kioskId: 'master',
        scopes: ['*'],
        rateLimit: 600,
      };
    }
    const hash = await sha256Hex(candidateKey);
    const r = await sbFetch(`api_keys?key_hash=eq.${hash}&is_active=eq.true&select=*&limit=1`);
    const row = Array.isArray(r.data) ? r.data[0] : null;
    if (!row) return null;

    // 마지막 사용 시각 비동기 갱신
    sbFetch(`api_keys?id=eq.${row.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_used_at: new Date().toISOString() }),
    }).catch(() => {});

    return {
      type: 'api_key',
      actorName: row.name || row.key_prefix,
      actorId: `apikey:${row.id}`,
      kioskId: row.kiosk_id || row.name || '',
      scopes: Array.isArray(row.scopes) ? row.scopes : ['read'],
      rateLimit: Number(row.rate_limit_per_min) || 120,
    };
  }

  // 3) Firebase ID 토큰 (관리자 페이지 또는 로그인된 웹앱 사용자)
  const fbToken = firebaseTokenHeader || (bearer && !bearer.startsWith('yn_') ? bearer : '');
  if (fbToken && FIREBASE_API_KEY) {
    try {
      const lookRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: fbToken }),
        },
      );
      const lookJson = await lookRes.json();
      const uid = lookJson?.users?.[0]?.localId;
      if (!uid) return null;
      const uRes = await sbFetch(`app_users?id=eq.${encodeURIComponent(uid)}&select=id,username,display_name,role&limit=1`);
      const uRow = Array.isArray(uRes.data) ? uRes.data[0] : null;
      const role = uRow?.role || 'user';
      if (role === 'admin' || role === 'superadmin') {
        return {
          type: 'firebase_admin',
          actorName: uRow?.display_name || uRow?.username || uid,
          actorId: uid,
          kioskId: '',
          scopes: ['*'],
          rateLimit: 300,
        };
      }
      if (allowNormalFirebaseUser) {
        return {
          type: 'firebase_user',
          actorName: uRow?.display_name || uRow?.username || uid,
          actorId: uid,
          kioskId: '',
          scopes: ['dispatch'],
          rateLimit: 120,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

function hasScope(ctx: AuthContext, required: string): boolean {
  return ctx.scopes.includes('*') || ctx.scopes.includes(required);
}

// ── 통합 시간표 로더 (예약 + 월별 정규 + 고정일정 + 대기열 + 블록 + 홈페이지 휴일) ─
function detectSource(row: Record<string, unknown>): string {
  const uid = String(row.user_id || '');
  const upd = String(row.updated_by || '');
  if (uid === 'webmaker_home' || upd.startsWith('webmaker:')) return 'webmaker';
  if (uid === 'google_sheets' || upd.startsWith('google_sheets')) return 'google_sheets';
  if (uid.startsWith('kiosk:') || upd.startsWith('kiosk:')) return 'kiosk';
  return 'internal';
}

function formatReservationDto(row: Record<string, unknown>, dateOverride = '') {
  const date = dateOverride || weekDayToIsoDate(String(row.week_id || ''), String(row.day_id || ''));
  const hour = String(row.hour || '');
  const comments = Array.isArray(row.comments) ? row.comments : [];
  const checkinComment = comments.find((c: Record<string, unknown>) =>
    String(c?.text || '').includes('[키오스크 입실]'),
  ) as Record<string, unknown> | undefined;

  return {
    id: row.id ?? null,
    key: row.key,
    date,
    weekId: row.week_id,
    dayId: row.day_id,
    room: row.room,
    startHour: hour,
    endHour: nextHourLabel(hour),
    status: row.status || 'approved',
    source: detectSource(row),
    teamId: row.team_id || 'external',
    teamName: row.team_name || '',
    lessonName: row.lesson_name || '',
    title: row.lesson_name || row.team_name || '',
    applicantName: row.applicant_name || row.user_name || '',
    leaderName: row.leader_name || row.user_name || '',
    department: row.department || '',
    note: row.note || '',
    memo: row.memo || '',
    isFixed: !!row.is_fixed,
    checkedIn: !!checkinComment,
    checkedInAt: checkinComment?.createdAt || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

async function loadDayState(isoDate: string) {
  const meta = parseIsoDateMeta(isoDate);
  if (!meta) throw new Error('날짜 형식이 올바르지 않습니다. (YYYY-MM-DD)');

  const [resR, reqR, monthR, fixedR, blockR, wmBlockR] = await Promise.all([
    sbFetch(`reservations?week_id=eq.${meta.weekId}&day_id=eq.${meta.dayId}&select=*`),
    sbFetch(`reservation_requests?week_id=eq.${meta.weekId}&day_id=eq.${meta.dayId}&status=eq.pending&select=*`),
    sbFetch(`app_settings?key=eq.sheet_month_${meta.monthKey}&select=value&limit=1`),
    sbFetch(`fixed_schedules?day=eq.${meta.dayId}&select=*`),
    sbFetch(`room_blocks?day=eq.${meta.dayId}&select=*`),
    sbFetch(`app_settings?key=eq.webmaker_blocks&select=value&limit=1`),
  ]);

  const reservations = Array.isArray(resR.data) ? (resR.data as Record<string, unknown>[]) : [];
  const requests = Array.isArray(reqR.data) ? (reqR.data as Record<string, unknown>[]) : [];
  const monthSchedules = Array.isArray((monthR.data as Record<string, unknown>[])?.[0]?.value && ((monthR.data as Record<string, unknown>[])[0].value as Record<string, unknown>).schedules)
    ? ((((monthR.data as Record<string, unknown>[])[0].value as Record<string, unknown>).schedules as Record<string, unknown>[]).filter((s) => s.day === meta.dayId))
    : null;
  const fixedRows = Array.isArray(fixedR.data) ? (fixedR.data as Record<string, unknown>[]) : [];
  const roomBlocks = Array.isArray(blockR.data) ? (blockR.data as Record<string, unknown>[]) : [];
  const wmBlocksVal = ((wmBlockR.data as Record<string, unknown>[])?.[0]?.value as Record<string, unknown>) || {};
  const wmHolidays = Array.isArray(wmBlocksVal.holidays) ? (wmBlocksVal.holidays as Record<string, unknown>[]) : [];
  const wmHolidayTimes = Array.isArray(wmBlocksVal.holidayTimes) ? (wmBlocksVal.holidayTimes as Record<string, unknown>[]) : [];

  // 고정/정규 일정 슬롯 맵 구성 (개별 예약이 우선)
  const fixedSlotMap = new Map<string, Record<string, unknown>>();
  const activeFixed: Record<string, unknown>[] = [];
  if (monthSchedules && monthSchedules.length > 0) {
    activeFixed.push(...monthSchedules);
    for (const f of fixedRows) {
      const d = (f.data as Record<string, unknown>) || {};
      if (d.source !== 'google_sheets') {
        activeFixed.push({
          room: f.room,
          startHour: f.start_hour,
          endHour: f.end_hour,
          teamId: f.team_id,
          teamName: f.team_name,
          leaderName: d.leaderName || d.userName || '',
          note: d.note || '',
          sheetOwner: d.sheetOwner || '',
          department: d.department || '',
          strikethrough: !!d.strikethrough,
          isDeptBlock: !!d.isDeptBlock,
          source: d.source || 'internal',
        });
      }
    }
  } else {
    for (const f of fixedRows) {
      const d = (f.data as Record<string, unknown>) || {};
      activeFixed.push({
        room: f.room,
        startHour: f.start_hour,
        endHour: f.end_hour,
        teamId: f.team_id,
        teamName: f.team_name,
        leaderName: d.leaderName || d.userName || '',
        note: d.note || '',
        sheetOwner: d.sheetOwner || '',
        department: d.department || '',
        strikethrough: !!d.strikethrough,
        isDeptBlock: !!d.isDeptBlock,
        source: d.source || 'internal',
      });
    }
  }

  for (const fs of activeFixed) {
    const hrs = expandHourRange(String(fs.startHour || ''), String(fs.endHour || ''));
    for (const h of hrs) {
      const k = slotKey(h, String(fs.room || ''));
      if (!fixedSlotMap.has(k)) {
        fixedSlotMap.set(k, {
          key: k,
          date: isoDate,
          weekId: meta.weekId,
          dayId: meta.dayId,
          room: fs.room,
          startHour: h,
          endHour: nextHourLabel(h),
          status: fs.strikethrough ? 'tentative' : 'approved',
          source: fs.source || 'fixed',
          teamId: fs.teamId || 'external',
          teamName: fs.teamName || '',
          lessonName: fs.teamName || '',
          title: fs.teamName || '',
          applicantName: fs.sheetOwner || '정규 일정',
          leaderName: fs.leaderName || '',
          department: fs.department || '',
          note: fs.note || '',
          isFixed: true,
          isDeptBlock: !!fs.isDeptBlock,
          strikethrough: !!fs.strikethrough,
        });
      }
    }
  }

  const resMap = new Map<string, Record<string, unknown>>();
  for (const r of reservations) {
    resMap.set(String(r.key), formatReservationDto(r, isoDate));
  }

  const reqMap = new Map<string, Record<string, unknown>[]>();
  for (const q of requests) {
    const k = String(q.key);
    const list = reqMap.get(k) || [];
    list.push({
      id: q.id,
      teamId: q.team_id,
      teamName: q.team_name,
      applicantName: q.applicant_name || q.user_name || '',
      lessonName: q.lesson_name || '',
      note: q.note || '',
      createdAt: q.created_at,
    });
    reqMap.set(k, list);
  }

  return { meta, resMap, fixedSlotMap, reqMap, roomBlocks, wmHolidays, wmHolidayTimes };
}

function buildRoomSchedule(
  room: string,
  dayState: Awaited<ReturnType<typeof loadDayState>>,
  nowKst: ReturnType<typeof getKstNow>,
) {
  const { meta, resMap, fixedSlotMap, reqMap, roomBlocks, wmHolidays, wmHolidayTimes } = dayState;
  const normR = room.replace(/\s+/g, '');
  const floor = FLOORS.find((f) => f.rooms.includes(room));
  const deptInfo = ROOM_DEPT_MAP[room] || { dept: '', manager: '' };

  const dayHoliday = wmHolidays.find(
    (h) => h.date === meta.date && String(h.room || '').replace(/\s+/g, '') === normR,
  );

  const slots = HOURS.map((hour) => {
    const k = slotKey(hour, room);
    const endHour = nextHourLabel(hour);
    const booking = resMap.get(k) || fixedSlotMap.get(k) || null;
    const pendingRequests = reqMap.get(k) || [];

    const wmHt = wmHolidayTimes.find(
      (h) => h.date === meta.date && h.hour === hour && String(h.room || '').replace(/\s+/g, '') === normR,
    );
    const hNum = parseInt(hour, 10);
    const rBlock = roomBlocks.find(
      (b) =>
        b.room === room &&
        parseInt(String(b.start_hour || '0'), 10) <= hNum &&
        parseInt(String(b.end_hour || '0'), 10) > hNum,
    );

    let status: 'available' | 'occupied' | 'pending' | 'holiday' | 'blocked' = 'available';
    let blockInfo: Record<string, unknown> | null = null;

    if (booking) {
      status = booking.status === 'pending' ? 'pending' : 'occupied';
    } else if (pendingRequests.length > 0) {
      status = 'pending';
    } else if (dayHoliday) {
      status = 'holiday';
      blockInfo = { type: 'holiday', reason: '홈페이지 휴일', category: dayHoliday.category || '' };
    } else if (wmHt) {
      status = 'holiday';
      blockInfo = { type: 'holiday_time', reason: String(wmHt.content || '홈페이지 휴일시간') };
    } else if (rBlock) {
      const bData = (rBlock.data as Record<string, unknown>) || {};
      status = 'blocked';
      blockInfo = {
        type: 'room_block',
        reason: String(rBlock.reason || bData.note || '전용 시간대'),
        allowedTeamId: String(bData.allowedTeamId || ''),
      };
    }

    return {
      hour,
      endHour,
      key: k,
      status,
      available: status === 'available',
      booking,
      pendingCount: pendingRequests.length,
      block: blockInfo,
    };
  });

  const isToday = meta.date === nowKst.isoDate;
  const curIdx = isToday ? HOURS.indexOf(nowKst.currentHour) : -1;
  const currentSlot = curIdx >= 0 ? slots[curIdx] : null;
  const nextBookingSlot =
    curIdx >= 0
      ? slots.slice(curIdx + 1).find((s) => s.booking !== null) || null
      : slots.find((s) => s.booking !== null) || null;

  return {
    room,
    floorId: floor?.id || '',
    floorLabel: floor?.label || '',
    department: deptInfo.dept,
    manager: deptInfo.manager,
    homepageLinked: !!deptInfo.homepageLinked,
    currentStatus: currentSlot ? currentSlot.status : isToday ? 'closed' : 'scheduled',
    currentBooking: currentSlot?.booking || null,
    nextBooking: nextBookingSlot?.booking || null,
    availableCount: slots.filter((s) => s.available).length,
    slots,
  };
}

// ── Google Apps Script 연동 (구글시트 + 홈페이지 즉시 동기화) ─────────────────
async function notifyGasSheetSync(payload: Record<string, unknown>) {
  try {
    const r = await sbFetch('app_settings?key=eq.google_sheets_config&select=value&limit=1');
    const cfg = ((r.data as Record<string, unknown>[])?.[0]?.value as Record<string, unknown>) || {};
    const gasUrl = String(cfg.gasWebAppUrl || Deno.env.get('GAS_WEB_APP_URL') || '');
    if (!gasUrl) return;
    await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ apiToken: cfg.apiToken || '', ...payload }),
    });
  } catch {
    // 시트/홈페이지 동기화 지연이 API 응답을 막지 않도록 비치명 처리
  }
}

// ── Webhook 발송 엔진 (HMAC-SHA256 서명 · 8초 타임아웃 · 1회 자동 재시도) ──────
async function dispatchWebhookEvent(
  event: string,
  data: Record<string, unknown>,
  options: { targetEndpointId?: string } = {},
) {
  const query = options.targetEndpointId
    ? `webhook_endpoints?id=eq.${encodeURIComponent(options.targetEndpointId)}&select=*`
    : 'webhook_endpoints?is_active=eq.true&select=*';

  const epRes = await sbFetch(query);
  const endpoints = Array.isArray(epRes.data) ? (epRes.data as Record<string, unknown>[]) : [];
  const matched = options.targetEndpointId
    ? endpoints
    : endpoints.filter((ep) => {
        const evs = Array.isArray(ep.events) ? (ep.events as string[]) : [];
        return evs.includes('*') || evs.includes(event);
      });

  if (matched.length === 0) {
    return { delivered: 0, results: [] };
  }

  const eventId = `evt_${crypto.randomUUID().replace(/-/g, '')}`;
  const timestamp = new Date().toISOString();
  const envelope = {
    id: eventId,
    event,
    apiVersion: API_VERSION,
    timestamp,
    data,
  };
  const rawBody = JSON.stringify(envelope);

  const results = await Promise.all(
    matched.map(async (ep) => {
      const epId = String(ep.id);
      const targetUrl = String(ep.url || '');
      const secret = String(ep.secret || '');
      const deliveryId = `dlv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const signature = secret ? await hmacSha256Hex(secret, `${timestamp}.${rawBody}`) : '';

      let statusCode: number | null = null;
      let responseBody = '';
      let ok = false;
      let errorMsg = '';
      const started = Date.now();

      for (let attempt = 1; attempt <= 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(targetUrl, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'User-Agent': `Youthnaroo-Webhook/${API_VERSION}`,
              'X-Youthnaroo-Event': event,
              'X-Youthnaroo-Delivery': deliveryId,
              'X-Youthnaroo-Timestamp': timestamp,
              'X-Youthnaroo-Signature': signature ? `sha256=${signature}` : '',
            },
            body: rawBody,
          });
          clearTimeout(timer);
          statusCode = res.status;
          responseBody = (await res.text()).slice(0, 500);
          ok = res.ok;
          errorMsg = ok ? '' : `HTTP ${res.status}`;
          if (ok || (res.status >= 400 && res.status < 500)) break; // 4xx는 재시도 안 함
        } catch (err) {
          clearTimeout(timer);
          errorMsg = err instanceof Error ? err.message : String(err);
        }
        if (attempt === 1) await new Promise((r) => setTimeout(r, 600));
      }

      const durationMs = Date.now() - started;

      // 발송 로그 기록 + 엔드포인트 상태 갱신
      await Promise.all([
        sbFetch('webhook_deliveries', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            endpoint_id: epId,
            event,
            event_id: eventId,
            url: targetUrl,
            payload: envelope,
            status_code: statusCode,
            response_body: responseBody,
            duration_ms: durationMs,
            ok,
            error: errorMsg,
          }),
        }),
        sbFetch(`webhook_endpoints?id=eq.${epId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            last_status_code: statusCode,
            last_error: errorMsg,
            last_triggered_at: new Date().toISOString(),
            failure_count: ok ? 0 : (Number(ep.failure_count) || 0) + 1,
            updated_at: new Date().toISOString(),
          }),
        }),
      ]).catch(() => {});

      return { endpointId: epId, name: ep.name, url: targetUrl, ok, statusCode, durationMs, error: errorMsg };
    }),
  );

  return { delivered: results.length, eventId, results };
}

// ── 활동 로그 기록 ──────────────────────────────────────────────────────────
async function logActivity(
  logType: string,
  actionText: string,
  ctx: AuthContext,
  extra: { weekId?: string; dayId?: string; room?: string; hour?: string; teamId?: string; teamName?: string; before?: unknown; after?: unknown },
) {
  await sbFetch('activity_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      log_type: logType,
      action: actionText,
      user_id: ctx.actorId,
      user_name: ctx.actorName,
      team_id: extra.teamId || '',
      team_name: extra.teamName || '',
      room: extra.room || '',
      hour: extra.hour || '',
      day: extra.dayId || '',
      week_id: extra.weekId || '',
      data: {
        displayName: ctx.kioskId ? `키오스크(${ctx.kioskId})` : ctx.actorName,
        userRole: ctx.type,
        before: extra.before ?? null,
        after: extra.after ?? null,
      },
    }),
  }).catch(() => {});
}

// ── 경로 정규화 (/functions/v1/kiosk-api/v1/... → /v1/...) ──────────────────
function normalizeApiPath(rawPathname: string): string {
  let p = rawPathname.replace(/\/+$/, '') || '/';
  p = p.replace(/^\/functions\/v1\/kiosk-api/, '');
  p = p.replace(/^\/kiosk-api/, '');
  if (!p.startsWith('/')) p = '/' + p;
  return p;
}

// ── 메인 요청 핸들러 ────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    const url = new URL(req.url);
    const path = normalizeApiPath(url.pathname);
    const method = req.method.toUpperCase();
    const nowKst = getKstNow();

    // ── 1) 공개 헬스체크: GET /v1/health (또는 /health, /) ──────────────────
    if (method === 'GET' && (path === '/' || path === '/health' || path === '/v1/health')) {
      const meta = parseIsoDateMeta(nowKst.isoDate)!;
      return jsonRes({
        ok: true,
        service: 'youthnaroo-kiosk-api',
        version: API_VERSION,
        nowKst: nowKst.isoTimestamp,
        today: meta.date,
        currentHour: nowKst.currentHour,
        weekId: meta.weekId,
        dayId: meta.dayId,
        dayLabel: meta.dayFull,
      });
    }

    // ── 2) 내부 웹훅 디스패치: POST /v1/internal/dispatch ────────────────────
    // 웹앱·안드로이드·Apps Script에서 예약 변경 시 키오스크 웹훅 발송용
    if (method === 'POST' && path === '/v1/internal/dispatch') {
      const ctx = await authenticate(req, true);
      if (!ctx) return errRes('UNAUTHORIZED', '인증 토큰 또는 API 키가 필요합니다.', 401);
      const body = await req.json().catch(() => ({}));
      const event = String(body.event || '');
      if (!VALID_WEBHOOK_EVENTS.includes(event) || event === '*') {
        return errRes('INVALID_EVENT', `지원하지 않는 이벤트입니다: ${event}`, 400);
      }
      const result = await dispatchWebhookEvent(event, (body.data as Record<string, unknown>) || {});
      return jsonRes({ ok: true, ...result });
    }

    // ── 3) 모든 /v1/* 엔드포인트 인증 + Rate Limit ──────────────────────────
    const ctx = await authenticate(req, false);
    if (!ctx) {
      return errRes(
        'UNAUTHORIZED',
        '유효한 API 키(X-API-Key) 또는 관리자 인증 토큰이 필요합니다.',
        401,
      );
    }

    const rl = checkRateLimit(ctx.actorId, ctx.rateLimit);
    if (!rl.ok) {
      return errRes('RATE_LIMITED', `분당 요청 한도(${ctx.rateLimit}회)를 초과했습니다.`, 429);
    }
    const rlHeaders = { 'X-RateLimit-Remaining': String(rl.remaining) };

    // ── 4) GET /v1/rooms ───────────────────────────────────────────────────
    if (method === 'GET' && path === '/v1/rooms') {
      if (!hasScope(ctx, 'read')) return errRes('FORBIDDEN', 'read 권한이 필요합니다.', 403);
      const rooms = ALL_ROOMS.map((room) => {
        const floor = FLOORS.find((f) => f.rooms.includes(room));
        const info = ROOM_DEPT_MAP[room] || { dept: '', manager: '' };
        return {
          room,
          floorId: floor?.id || '',
          floorLabel: floor?.label || '',
          department: info.dept,
          manager: info.manager,
          homepageLinked: !!info.homepageLinked,
        };
      });
      return jsonRes(
        { ok: true, operatingHours: { start: '09:00', end: '22:00', slots: HOURS }, floors: FLOORS, rooms },
        200,
        rlHeaders,
      );
    }

    // ── 5) GET /v1/teams ───────────────────────────────────────────────────
    if (method === 'GET' && path === '/v1/teams') {
      if (!hasScope(ctx, 'read')) return errRes('FORBIDDEN', 'read 권한이 필요합니다.', 403);
      const [tRes, wmRes] = await Promise.all([
        sbFetch('teams?select=*'),
        sbFetch('app_settings?key=eq.webmaker_sync_state&select=value&limit=1'),
      ]);
      const teams = (Array.isArray(tRes.data) ? (tRes.data as Record<string, unknown>[]) : []).map((t) => ({
        id: t.id,
        name: t.name,
        shortName: t.short_name || '',
        fullType: t.full_type || '',
        typicalRooms: t.typical_rooms || [],
        hex: t.hex || '',
        hexText: t.hex_text || '',
        deptConfig: t.dept_config || { enabled: false, list: [] },
      }));
      const wmVal = ((wmRes.data as Record<string, unknown>[])?.[0]?.value as Record<string, unknown>) || {};
      const homepageCrews = Array.isArray(wmVal.crews) ? wmVal.crews : [];
      return jsonRes({ ok: true, teams, homepageCrews }, 200, rlHeaders);
    }

    // ── 6) GET /v1/schedule 및 GET /v1/schedule/now ────────────────────────
    if (method === 'GET' && (path === '/v1/schedule' || path === '/v1/schedule/now')) {
      if (!hasScope(ctx, 'read')) return errRes('FORBIDDEN', 'read 권한이 필요합니다.', 403);
      const dateParam = url.searchParams.get('date') || nowKst.isoDate;
      const roomParam = url.searchParams.get('room') || '';
      const floorParam = url.searchParams.get('floor') || '';

      const dayState = await loadDayState(dateParam);
      let targetRooms = ALL_ROOMS;
      if (roomParam) {
        const norm = normalizeRoom(roomParam);
        if (!norm) return errRes('INVALID_ROOM', `존재하지 않는 공간입니다: ${roomParam}`, 400);
        targetRooms = [norm];
      } else if (floorParam) {
        const fl = FLOORS.find((f) => f.id === floorParam || f.label === floorParam);
        if (!fl) return errRes('INVALID_FLOOR', `존재하지 않는 층/구역입니다: ${floorParam}`, 400);
        targetRooms = fl.rooms;
      }

      const rooms = targetRooms.map((r) => buildRoomSchedule(r, dayState, nowKst));

      if (path === '/v1/schedule/now') {
        const summary = rooms.map((r) => ({
          room: r.room,
          floorId: r.floorId,
          floorLabel: r.floorLabel,
          department: r.department,
          currentStatus: r.currentStatus,
          currentBooking: r.currentBooking,
          nextBooking: r.nextBooking,
          availableHoursToday: r.slots.filter((s) => s.available && s.hour >= nowKst.currentHour).map((s) => s.hour),
        }));
        return jsonRes(
          {
            ok: true,
            meta: {
              ...dayState.meta,
              nowKst: nowKst.isoTimestamp,
              currentHour: nowKst.currentHour,
            },
            summary: {
              totalRooms: summary.length,
              availableNow: summary.filter((s) => s.currentStatus === 'available').length,
              occupiedNow: summary.filter((s) => s.currentStatus === 'occupied').length,
              pendingNow: summary.filter((s) => s.currentStatus === 'pending').length,
            },
            rooms: summary,
          },
          200,
          rlHeaders,
        );
      }

      return jsonRes(
        {
          ok: true,
          meta: {
            ...dayState.meta,
            nowKst: nowKst.isoTimestamp,
            currentHour: nowKst.currentHour,
          },
          hours: HOURS,
          rooms,
        },
        200,
        rlHeaders,
      );
    }

    // ── 7) GET /v1/availability ────────────────────────────────────────────
    if (method === 'GET' && path === '/v1/availability') {
      if (!hasScope(ctx, 'read')) return errRes('FORBIDDEN', 'read 권한이 필요합니다.', 403);
      const dateParam = url.searchParams.get('date') || nowKst.isoDate;
      const roomParam = url.searchParams.get('room') || '';
      const dayState = await loadDayState(dateParam);

      let targetRooms = ALL_ROOMS;
      if (roomParam) {
        const norm = normalizeRoom(roomParam);
        if (!norm) return errRes('INVALID_ROOM', `존재하지 않는 공간입니다: ${roomParam}`, 400);
        targetRooms = [norm];
      }

      const items = targetRooms.map((r) => {
        const sched = buildRoomSchedule(r, dayState, nowKst);
        return {
          room: r,
          floorLabel: sched.floorLabel,
          availableHours: sched.slots.filter((s) => s.available).map((s) => s.hour),
          unavailable: sched.slots
            .filter((s) => !s.available)
            .map((s) => ({
              hour: s.hour,
              status: s.status,
              reason: s.booking ? String(s.booking.title || s.booking.teamName || '예약됨') : String(s.block?.reason || '차단됨'),
            })),
        };
      });

      return jsonRes({ ok: true, date: dateParam, dayLabel: dayState.meta.dayFull, items }, 200, rlHeaders);
    }

    // ── 8) GET /v1/reservations (기간/날짜/공간/팀/출처 조회) ───────────────
    if (method === 'GET' && path === '/v1/reservations') {
      if (!hasScope(ctx, 'read')) return errRes('FORBIDDEN', 'read 권한이 필요합니다.', 403);
      const dateParam = url.searchParams.get('date');
      const fromParam = url.searchParams.get('from');
      const toParam = url.searchParams.get('to');
      const roomParam = url.searchParams.get('room');
      const teamIdParam = url.searchParams.get('teamId');
      const statusParam = url.searchParams.get('status');
      const sourceParam = url.searchParams.get('source');

      const dates: string[] = [];
      if (dateParam) {
        if (!parseIsoDateMeta(dateParam)) return errRes('INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.', 400);
        dates.push(dateParam);
      } else if (fromParam && toParam) {
        const m1 = parseIsoDateMeta(fromParam);
        const m2 = parseIsoDateMeta(toParam);
        if (!m1 || !m2) return errRes('INVALID_DATE', 'from/to는 YYYY-MM-DD 형식이어야 합니다.', 400);
        const d1 = new Date(`${fromParam}T00:00:00Z`);
        const d2 = new Date(`${toParam}T00:00:00Z`);
        const diffDays = Math.round((d2.getTime() - d1.getTime()) / 86400000);
        if (diffDays < 0 || diffDays > 62) {
          return errRes('INVALID_RANGE', '조회 기간은 최대 62일 이내여야 합니다.', 400);
        }
        for (let i = 0; i <= diffDays; i++) {
          const cur = new Date(d1.getTime() + i * 86400000);
          dates.push(cur.toISOString().slice(0, 10));
        }
      } else {
        dates.push(nowKst.isoDate);
      }

      const weekSet = new Set<string>();
      const validWeekDay = new Map<string, string>();
      for (const ds of dates) {
        const dm = parseIsoDateMeta(ds)!;
        weekSet.add(dm.weekId);
        validWeekDay.set(`${dm.weekId}|${dm.dayId}`, ds);
      }

      const filters = [`week_id=in.(${Array.from(weekSet).join(',')})`];
      if (roomParam) {
        const norm = normalizeRoom(roomParam);
        if (!norm) return errRes('INVALID_ROOM', `존재하지 않는 공간입니다: ${roomParam}`, 400);
        filters.push(`room=eq.${encodeURIComponent(norm)}`);
      }
      if (teamIdParam) filters.push(`team_id=eq.${encodeURIComponent(teamIdParam)}`);
      if (statusParam) filters.push(`status=eq.${encodeURIComponent(statusParam)}`);

      const r = await sbFetch(`reservations?${filters.join('&')}&select=*&order=week_id.asc,hour.asc&limit=1000`);
      const rows = Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : [];
      const items = rows
        .filter((row) => validWeekDay.has(`${row.week_id}|${row.day_id}`))
        .map((row) => formatReservationDto(row, validWeekDay.get(`${row.week_id}|${row.day_id}`) || ''))
        .filter((dto) => !sourceParam || dto.source === sourceParam)
        .sort((a, b) => (a.date + a.startHour + a.room).localeCompare(b.date + b.startHour + b.room));

      return jsonRes({ ok: true, count: items.length, reservations: items }, 200, rlHeaders);
    }

    // ── 9) GET /v1/reservations/:id ────────────────────────────────────────
    const resIdMatch = /^\/v1\/reservations\/([^/]+)$/.exec(path);
    if (method === 'GET' && resIdMatch) {
      if (!hasScope(ctx, 'read')) return errRes('FORBIDDEN', 'read 권한이 필요합니다.', 403);
      const idVal = decodeURIComponent(resIdMatch[1]);
      const r = await sbFetch(`reservations?id=eq.${encodeURIComponent(idVal)}&select=*&limit=1`);
      const row = Array.isArray(r.data) ? (r.data[0] as Record<string, unknown>) : null;
      if (!row) return errRes('NOT_FOUND', '예약을 찾을 수 없습니다.', 404);
      return jsonRes({ ok: true, reservation: formatReservationDto(row) }, 200, rlHeaders);
    }

    // ── 10) POST /v1/reservations (단일/연속 시간대 원자 예약) ───────────────
    if (method === 'POST' && path === '/v1/reservations') {
      if (!hasScope(ctx, 'reserve')) return errRes('FORBIDDEN', 'reserve 권한이 필요합니다.', 403);
      const body = await req.json().catch(() => ({}));
      const dateStr = String(body.date || nowKst.isoDate).trim();
      const room = normalizeRoom(String(body.room || ''));
      const startHour = String(body.startHour || body.hour || '').trim();
      const endHour = String(body.endHour || nextHourLabel(startHour)).trim();
      const teamId = String(body.teamId || 'external').trim();
      const teamName = String(body.teamName || body.lessonName || '현장 예약').trim();
      const lessonName = String(body.lessonName || teamName).trim();
      const applicantName = String(body.applicantName || body.userName || '키오스크 이용자').trim();
      const leaderName = String(body.leaderName || applicantName).trim();
      const department = String(body.department || '').trim();
      const note = String(body.note || '키오스크 예약').trim();
      const memo = String(body.memo || '').trim();
      const kioskId = String(body.kioskId || ctx.kioskId || 'kiosk').trim();
      const reqStatus = body.status === 'pending' ? 'pending' : 'approved';
      const allowFixedOverride = body.allowFixedOverride === true && ctx.type === 'firebase_admin';

      const dateMeta = parseIsoDateMeta(dateStr);
      if (!dateMeta) return errRes('INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.', 400);
      if (!room) return errRes('INVALID_ROOM', `유효하지 않은 공간명입니다: ${body.room || ''}`, 400);
      const hours = expandHourRange(startHour, endHour);
      if (!hours.length) {
        return errRes('INVALID_TIME', `유효하지 않은 시간 범위입니다 (${startHour} ~ ${endHour}). 허용: 09:00~22:00`, 400);
      }

      // 충돌 검사 (기존 예약 + 고정/정규 일정 + 홈페이지 휴일/휴일시간 + 전용 블록)
      const dayState = await loadDayState(dateStr);
      const sched = buildRoomSchedule(room, dayState, nowKst);
      const conflicts: { hour: string; status: string; reason: string }[] = [];
      for (const h of hours) {
        const sl = sched.slots.find((s) => s.hour === h);
        if (!sl) continue;
        if (sl.status === 'available') continue;
        // 정규일정의 빈 부서관리 블록(isDeptBlock) 또는 취소선은 키오스크가 아닌 관리자 오버라이드 시 허용 가능
        if (allowFixedOverride && sl.booking?.isFixed) continue;
        conflicts.push({
          hour: h,
          status: sl.status,
          reason: sl.booking ? String(sl.booking.title || sl.booking.teamName || '예약됨') : String(sl.block?.reason || '차단됨'),
        });
      }
      if (conflicts.length > 0) {
        return errRes('SLOT_CONFLICT', '선택한 시간대에 이미 예약 또는 차단 일정이 있습니다.', 409, { conflicts });
      }

      // 원자 예약 (reserve_slot RPC 우선, 미설치 환경 시 INSERT 폴백)
      const createdRows: Record<string, unknown>[] = [];
      const insertedKeys: string[] = [];

      for (const h of hours) {
        const k = slotKey(h, room);
        const rowPayload = {
          key: k,
          week_id: dateMeta.weekId,
          day_id: dateMeta.dayId,
          team_id: teamId,
          team_name: teamName,
          team_key: teamId === 'external' ? `kiosk:${teamName}` : teamId,
          user_id: `kiosk:${kioskId}`,
          user_name: leaderName,
          leader_name: leaderName,
          applicant_name: applicantName,
          room,
          hour: h,
          status: reqStatus,
          co_team_ids: [],
          is_fixed: false,
          note,
          comments: [
            {
              id: crypto.randomUUID(),
              text: `[키오스크 예약] ${kioskId} · ${teamName} (${applicantName})`,
              author: `키오스크(${kioskId})`,
              isLog: true,
              createdAt: new Date().toISOString(),
            },
          ],
          approved_by: reqStatus === 'approved' ? `kiosk:${kioskId}` : '',
          lesson_name: lessonName,
          memo: memo || `키오스크(${kioskId}) 현장 예약`,
          sheet_color: '',
          sheet_owner: `키오스크(${kioskId})`,
          updated_by: `kiosk:${kioskId}`,
          department,
          dept_mode: department ? 'dept' : 'team',
        };

        let insertedId: unknown = null;
        const rpcRes = await sbFetch('rpc/reserve_slot', {
          method: 'POST',
          body: JSON.stringify({ p_row: rowPayload }),
        });

        if (rpcRes.ok && rpcRes.data && typeof rpcRes.data === 'object') {
          const rd = rpcRes.data as Record<string, unknown>;
          if (rd.ok === false) {
            // 부분 성공 롤백
            for (const rk of insertedKeys) {
              await sbFetch(`reservations?week_id=eq.${dateMeta.weekId}&day_id=eq.${dateMeta.dayId}&key=eq.${encodeURIComponent(rk)}`, {
                method: 'DELETE',
              });
            }
            return errRes('SLOT_CONFLICT', `${h} 시간대가 방금 다른 사용자에 의해 선점되었습니다.`, 409, { hour: h });
          }
          insertedId = rd.id;
        } else {
          const ins = await sbFetch('reservations', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(rowPayload),
          });
          if (!ins.ok) {
            for (const rk of insertedKeys) {
              await sbFetch(`reservations?week_id=eq.${dateMeta.weekId}&day_id=eq.${dateMeta.dayId}&key=eq.${encodeURIComponent(rk)}`, {
                method: 'DELETE',
              });
            }
            return errRes('SLOT_CONFLICT', '예약 저장 중 충돌이 발생했습니다.', ins.status === 409 ? 409 : 500, ins.data);
          }
          insertedId = Array.isArray(ins.data) ? (ins.data[0] as Record<string, unknown>)?.id : null;
        }

        insertedKeys.push(k);
        createdRows.push({ ...rowPayload, id: insertedId, created_at: new Date().toISOString() });
      }

      const createdDtos = createdRows.map((row) => formatReservationDto(row, dateStr));

      // 활동 로그 + 구글시트/웹메이커 동기화 + 웹훅 발송
      const startNum = parseInt(hours[0], 10);
      const endNum = parseInt(endHour, 10);
      await logActivity(
        '키오스크_예약생성',
        `${dateStr} ${hours[0]}~${endHour} ${room} (${teamName} · ${applicantName})`,
        ctx,
        {
          weekId: dateMeta.weekId,
          dayId: dateMeta.dayId,
          room,
          hour: hours[0],
          teamId,
          teamName,
          after: { kioskId, hours, applicantName, note, status: reqStatus },
        },
      );

      const gasPromise = notifyGasSheetSync({
        action: 'reserve',
        weekId: dateMeta.weekId,
        dayId: dateMeta.dayId,
        day: dateMeta.dayFull,
        dateStr: dateMeta.dateStr,
        dateISO: dateStr,
        time: hours[0],
        endHour,
        timeRange: `${startNum}~${endNum}시`,
        room,
        teamName: lessonName || teamName,
        userName: applicantName,
        leaderName,
        note,
        activeTabName: dateMeta.monthTab,
      });

      const webhookPromise = dispatchWebhookEvent('reservation.created', {
        source: 'kiosk',
        kioskId,
        date: dateStr,
        room,
        startHour: hours[0],
        endHour,
        hours,
        reservations: createdDtos,
      });

      const [, webhookResult] = await Promise.all([gasPromise, webhookPromise]);

      return jsonRes(
        {
          ok: true,
          date: dateStr,
          room,
          startHour: hours[0],
          endHour,
          count: createdDtos.length,
          reservations: createdDtos,
          webhookDispatched: webhookResult.delivered,
        },
        201,
        rlHeaders,
      );
    }

    // ── 11) POST /v1/reservations/:id/checkin (키오스크 입실 체크인) ─────────
    const checkinMatch = /^\/v1\/reservations\/([^/]+)\/checkin$/.exec(path);
    if (method === 'POST' && checkinMatch) {
      if (!hasScope(ctx, 'checkin') && !hasScope(ctx, 'reserve')) {
        return errRes('FORBIDDEN', 'checkin 권한이 필요합니다.', 403);
      }
      const idVal = decodeURIComponent(checkinMatch[1]);
      const body = await req.json().catch(() => ({}));
      const kioskId = String(body.kioskId || ctx.kioskId || 'kiosk').trim();
      const headcount = body.headcount ? Number(body.headcount) : null;

      const r = await sbFetch(`reservations?id=eq.${encodeURIComponent(idVal)}&select=*&limit=1`);
      const row = Array.isArray(r.data) ? (r.data[0] as Record<string, unknown>) : null;
      if (!row) return errRes('NOT_FOUND', '예약을 찾을 수 없습니다.', 404);

      const checkedAt = nowKst.isoTimestamp;
      const comments = Array.isArray(row.comments) ? [...row.comments] : [];
      comments.push({
        id: crypto.randomUUID(),
        text: `[키오스크 입실] ${kioskId}${headcount ? ` · ${headcount}명` : ''} · ${checkedAt}`,
        author: `키오스크(${kioskId})`,
        isLog: true,
        createdAt: checkedAt,
      });

      const upd = await sbFetch(`reservations?id=eq.${encodeURIComponent(idVal)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ comments, updated_at: new Date().toISOString() }),
      });
      const updated = Array.isArray(upd.data) ? (upd.data[0] as Record<string, unknown>) : { ...row, comments };
      const dto = formatReservationDto(updated);

      await Promise.all([
        logActivity('키오스크_입실체크인', `${dto.date} ${dto.startHour} ${dto.room} (${dto.teamName})`, ctx, {
          weekId: dto.weekId as string,
          dayId: dto.dayId as string,
          room: dto.room as string,
          hour: dto.startHour,
          teamId: dto.teamId as string,
          teamName: dto.teamName as string,
          after: { kioskId, checkedInAt: checkedAt, headcount },
        }),
        dispatchWebhookEvent('reservation.checkin', {
          kioskId,
          checkedInAt: checkedAt,
          headcount,
          reservation: dto,
        }),
      ]);

      return jsonRes({ ok: true, checkedInAt: checkedAt, reservation: dto }, 200, rlHeaders);
    }

    // ── 12) PATCH /v1/reservations/:id (예약 수정/승인) ──────────────────────
    if (method === 'PATCH' && resIdMatch) {
      if (!hasScope(ctx, 'reserve')) return errRes('FORBIDDEN', 'reserve 권한이 필요합니다.', 403);
      const idVal = decodeURIComponent(resIdMatch[1]);
      const body = await req.json().catch(() => ({}));

      const r = await sbFetch(`reservations?id=eq.${encodeURIComponent(idVal)}&select=*&limit=1`);
      const existing = Array.isArray(r.data) ? (r.data[0] as Record<string, unknown>) : null;
      if (!existing) return errRes('NOT_FOUND', '예약을 찾을 수 없습니다.', 404);

      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.note !== undefined) patch.note = String(body.note);
      if (body.memo !== undefined) patch.memo = String(body.memo);
      if (body.lessonName !== undefined) patch.lesson_name = String(body.lessonName);
      if (body.applicantName !== undefined) patch.applicant_name = String(body.applicantName);
      if (body.leaderName !== undefined) patch.leader_name = String(body.leaderName);
      if (body.status === 'approved' || body.status === 'pending') patch.status = body.status;

      const upd = await sbFetch(`reservations?id=eq.${encodeURIComponent(idVal)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      });
      if (!upd.ok) return errRes('UPDATE_FAILED', '예약 수정에 실패했습니다.', 500, upd.data);

      const updated = Array.isArray(upd.data) ? (upd.data[0] as Record<string, unknown>) : { ...existing, ...patch };
      const dto = formatReservationDto(updated);
      const eventName =
        existing.status === 'pending' && updated.status === 'approved'
          ? 'reservation.approved'
          : 'reservation.updated';

      await Promise.all([
        logActivity('키오스크_예약수정', `${dto.date} ${dto.startHour} ${dto.room} (${dto.teamName})`, ctx, {
          weekId: dto.weekId as string,
          dayId: dto.dayId as string,
          room: dto.room as string,
          hour: dto.startHour,
          before: { status: existing.status, note: existing.note },
          after: patch,
        }),
        dispatchWebhookEvent(eventName, { reservation: dto }),
      ]);

      return jsonRes({ ok: true, reservation: dto }, 200, rlHeaders);
    }

    // ── 13) DELETE /v1/reservations/:id 또는 DELETE /v1/reservations (범위취소) ─
    if (method === 'DELETE' && (resIdMatch || path === '/v1/reservations')) {
      if (!hasScope(ctx, 'cancel')) return errRes('FORBIDDEN', 'cancel 권한이 필요합니다.', 403);
      const body = await req.json().catch(() => ({}));
      const reason = String(body.reason || url.searchParams.get('reason') || '키오스크 취소').trim();
      const targetRows: Record<string, unknown>[] = [];

      if (resIdMatch) {
        const idVal = decodeURIComponent(resIdMatch[1]);
        const r = await sbFetch(`reservations?id=eq.${encodeURIComponent(idVal)}&select=*&limit=1`);
        const row = Array.isArray(r.data) ? (r.data[0] as Record<string, unknown>) : null;
        if (!row) return errRes('NOT_FOUND', '취소할 예약을 찾을 수 없습니다.', 404);
        targetRows.push(row);
      } else {
        const dateStr = String(body.date || '').trim();
        const room = normalizeRoom(String(body.room || ''));
        const hours = Array.isArray(body.hours)
          ? (body.hours as string[])
          : body.startHour
            ? expandHourRange(String(body.startHour), String(body.endHour || nextHourLabel(String(body.startHour))))
            : [];
        const dm = parseIsoDateMeta(dateStr);
        if (!dm || !room || !hours.length) {
          return errRes('INVALID_PARAMS', 'date, room, hours(또는 startHour/endHour)를 모두 지정해주세요.', 400);
        }
        const keys = hours.map((h) => slotKey(h, room));
        const r = await sbFetch(
          `reservations?week_id=eq.${dm.weekId}&day_id=eq.${dm.dayId}&key=in.(${keys.map(encodeURIComponent).join(',')})&select=*`,
        );
        const rows = Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : [];
        if (!rows.length) return errRes('NOT_FOUND', '해당 조건의 예약이 없습니다.', 404);
        targetRows.push(...rows);
      }

      const cancelledDtos: ReturnType<typeof formatReservationDto>[] = [];
      for (const row of targetRows) {
        const del = await sbFetch(`reservations?id=eq.${encodeURIComponent(String(row.id))}`, { method: 'DELETE' });
        if (del.ok) cancelledDtos.push(formatReservationDto(row));
      }

      if (cancelledDtos.length > 0) {
        const first = cancelledDtos[0];
        const sortedHours = cancelledDtos.map((d) => d.startHour).sort();
        const dm = parseIsoDateMeta(first.date);

        await Promise.all([
          logActivity(
            '키오스크_예약취소',
            `${first.date} ${sortedHours.join(', ')} ${first.room} (${first.teamName})`,
            ctx,
            {
              weekId: first.weekId as string,
              dayId: first.dayId as string,
              room: first.room as string,
              hour: sortedHours[0],
              teamId: first.teamId as string,
              teamName: first.teamName as string,
              before: cancelledDtos,
              after: { reason },
            },
          ),
          dm
            ? notifyGasSheetSync({
                action: 'cancel',
                weekId: dm.weekId,
                dayId: dm.dayId,
                day: dm.dayFull,
                dateStr: dm.dateStr,
                dateISO: dm.date,
                time: sortedHours[0],
                endHour: nextHourLabel(sortedHours[sortedHours.length - 1]),
                room: first.room,
                teamName: first.lessonName || first.teamName,
                userName: first.applicantName,
                activeTabName: dm.monthTab,
              })
            : Promise.resolve(),
          dispatchWebhookEvent('reservation.cancelled', {
            reason,
            date: first.date,
            room: first.room,
            hours: sortedHours,
            reservations: cancelledDtos,
          }),
        ]);
      }

      return jsonRes({ ok: true, cancelledCount: cancelledDtos.length, reservations: cancelledDtos }, 200, rlHeaders);
    }

    // ── 14) Webhook 관리 API (/v1/webhooks...) ─────────────────────────────
    if (path === '/v1/webhooks' && method === 'GET') {
      if (!hasScope(ctx, 'webhooks')) return errRes('FORBIDDEN', 'webhooks 권한이 필요합니다.', 403);
      const r = await sbFetch('webhook_endpoints?select=*&order=created_at.desc');
      return jsonRes({ ok: true, webhooks: r.data || [] }, 200, rlHeaders);
    }

    if (path === '/v1/webhooks' && method === 'POST') {
      if (!hasScope(ctx, 'webhooks')) return errRes('FORBIDDEN', 'webhooks 권한이 필요합니다.', 403);
      const body = await req.json().catch(() => ({}));
      const name = String(body.name || '').trim();
      const targetUrl = String(body.url || '').trim();
      const events = Array.isArray(body.events) && body.events.length
        ? (body.events as string[]).filter((ev) => VALID_WEBHOOK_EVENTS.includes(ev))
        : ['reservation.created', 'reservation.updated', 'reservation.cancelled', 'reservation.approved', 'reservation.checkin'];

      if (!name || !/^https?:\/\/.+/.test(targetUrl)) {
        return errRes('INVALID_PARAMS', 'name과 유효한 http(s) url이 필요합니다.', 400);
      }
      const secret = String(body.secret || '').trim() || randomToken('whsec_', 24);
      const ins = await sbFetch('webhook_endpoints', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          name,
          url: targetUrl,
          secret,
          events,
          is_active: body.isActive !== false,
          created_by: ctx.actorName,
        }),
      });
      if (!ins.ok) return errRes('CREATE_FAILED', '웹훅 등록에 실패했습니다.', 500, ins.data);
      const created = Array.isArray(ins.data) ? ins.data[0] : ins.data;
      return jsonRes({ ok: true, webhook: created }, 201, rlHeaders);
    }

    if (path === '/v1/webhooks/deliveries' && method === 'GET') {
      if (!hasScope(ctx, 'webhooks')) return errRes('FORBIDDEN', 'webhooks 권한이 필요합니다.', 403);
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
      const endpointId = url.searchParams.get('endpointId');
      const filter = endpointId ? `&endpoint_id=eq.${encodeURIComponent(endpointId)}` : '';
      const r = await sbFetch(`webhook_deliveries?select=*${filter}&order=created_at.desc&limit=${limit}`);
      return jsonRes({ ok: true, deliveries: r.data || [] }, 200, rlHeaders);
    }

    const whTestMatch = /^\/v1\/webhooks\/([^/]+)\/test$/.exec(path);
    if (whTestMatch && method === 'POST') {
      if (!hasScope(ctx, 'webhooks')) return errRes('FORBIDDEN', 'webhooks 권한이 필요합니다.', 403);
      const epId = decodeURIComponent(whTestMatch[1]);
      const result = await dispatchWebhookEvent(
        'webhook.test',
        {
          message: '유스나루 예약시스템 키오스크 웹훅 연결 테스트입니다.',
          triggeredBy: ctx.actorName,
          nowKst: nowKst.isoTimestamp,
        },
        { targetEndpointId: epId },
      );
      return jsonRes({ ok: true, ...result }, 200, rlHeaders);
    }

    const whIdMatch = /^\/v1\/webhooks\/([^/]+)$/.exec(path);
    if (whIdMatch && method === 'PATCH') {
      if (!hasScope(ctx, 'webhooks')) return errRes('FORBIDDEN', 'webhooks 권한이 필요합니다.', 403);
      const epId = decodeURIComponent(whIdMatch[1]);
      const body = await req.json().catch(() => ({}));
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) patch.name = String(body.name).trim();
      if (body.url !== undefined) patch.url = String(body.url).trim();
      if (body.isActive !== undefined) patch.is_active = !!body.isActive;
      if (Array.isArray(body.events)) {
        patch.events = (body.events as string[]).filter((ev) => VALID_WEBHOOK_EVENTS.includes(ev));
      }
      const upd = await sbFetch(`webhook_endpoints?id=eq.${encodeURIComponent(epId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      });
      if (!upd.ok) return errRes('UPDATE_FAILED', '웹훅 수정 실패', 500, upd.data);
      return jsonRes({ ok: true, webhook: Array.isArray(upd.data) ? upd.data[0] : upd.data }, 200, rlHeaders);
    }

    if (whIdMatch && method === 'DELETE') {
      if (!hasScope(ctx, 'webhooks')) return errRes('FORBIDDEN', 'webhooks 권한이 필요합니다.', 403);
      const epId = decodeURIComponent(whIdMatch[1]);
      await sbFetch(`webhook_endpoints?id=eq.${encodeURIComponent(epId)}`, { method: 'DELETE' });
      return jsonRes({ ok: true, deletedId: epId }, 200, rlHeaders);
    }

    return errRes('NOT_FOUND', `지원하지 않는 엔드포인트입니다: ${method} ${path}`, 404);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return errRes('INTERNAL_ERROR', msg, 500);
  }
});
