#!/usr/bin/env node
/**
 * 유스나루 구글 스프레드시트 → Supabase 직접 동기화 CLI (단일 월 & 이전 월 전체 지원)
 *
 * 사용법:
 *   node scripts/sync-sheet-to-supabase.mjs --matrix <single.json> [--apply]
 *   node scripts/sync-sheet-to-supabase.mjs --multi <all_months.json> [--apply]
 */
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseSheetMatrix, DEFAULT_SHEET_COLOR_MAP } from '../public/js/sheet-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const includeWeekend = !args.includes('--no-weekend');
const includeDept = !args.includes('--no-dept');
const multiIdx = args.indexOf('--multi');
const matrixIdx = args.indexOf('--matrix');
const inputPath = multiIdx >= 0 ? args[multiIdx + 1] : (matrixIdx >= 0 ? args[matrixIdx + 1] : '');
const isMulti = multiIdx >= 0;
const spreadsheetId = '18BJCkk5_2Lddz_gvyGCDW6R0qPie32j683o3ZuknEV0';

if (!inputPath || !fs.existsSync(inputPath)) {
  console.error('사용법: node scripts/sync-sheet-to-supabase.mjs --multi <all_months.json> [--apply]');
  process.exit(1);
}

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/env.js'), 'utf8'), sandbox);
const { SUPABASE_URL, SUPABASE_ANON_KEY } = sandbox.window.ENV;

const headers = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  'Content-Type': 'application/json',
  Prefer: 'resolution=merge-duplicates,return=minimal',
};

const rawInput = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const monthsList = isMulti ? rawInput : [rawInput];
monthsList.sort((a, b) => (a.year - b.year) || (a.month - b.month));

async function sbReq(urlPath, method, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`${method} ${urlPath} failed (${res.status}): ${txt}`);
  }
}

async function upsertChunks(table, conflictCols, rows, size = 150) {
  for (let i = 0; i < rows.length; i += size) {
    await sbReq(`${table}?on_conflict=${conflictCols}`, 'POST', rows.slice(i, i + size));
  }
}

// 기존 웹/앱 사용자 직접 예약(user_id !== 'google_sheets') 보호 목록 로드
const protectedSlots = new Set();
if (apply) {
  let offset = 0;
  while (true) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/reservations?user_id=neq.google_sheets&select=week_id,day_id,key&limit=1000&offset=${offset}`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    });
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    rows.forEach(x => protectedSlots.add(`${x.week_id}|${x.day_id}|${x.key}`));
    if (rows.length < 1000) break;
    offset += 1000;
  }
  console.log(`🔒 기존 웹/앱 수동 예약 보호 슬롯: ${protectedSlots.size}건`);
}

const allDatedMap = new Map();
const monthSettingRows = [];
const syncedMonths = [];
let latestFixedRows = [];
let latestSheetName = '';

for (let idx = 0; idx < monthsList.length; idx++) {
  const mat = monthsList[idx];
  const parsed = parseSheetMatrix(mat);
  const monthKey = `${parsed.baseYear}-${String(parsed.baseMonth).padStart(2, '0')}`;
  const combined = [
    ...parsed.commonSchedules,
    ...(includeWeekend ? parsed.weekendRegular : []),
    ...(includeDept ? parsed.deptManagedSlots : []),
  ];

  // 월별 스냅샷(app_settings['sheet_month_YYYY-MM'])
  const monthSchedules = combined.map(f => ({
    id: `sheet-${monthKey}-${f.dayId}-${f.room}-${f.startHour}-${f.endHour}`.replace(/\//g, '_'),
    day: f.dayId,
    teamId: f.teamId || 'external',
    teamName: f.teamName,
    teamKey: f.teamId === 'external' ? `sheet:${f.teamName}` : f.teamId,
    room: f.room,
    startHour: f.startHour,
    endHour: f.endHour,
    note: f.note || '',
    createdBy: `구글 시트(${parsed.sheetName})`,
    leaderName: f.teacherName || '',
    userName: f.teacherName || '',
    sheetColor: f.sheetColor || '',
    sheetOwner: f.sheetOwner || '',
    department: f.department || '',
    strikethrough: !!f.strikethrough,
    isDeptBlock: !!f.isDeptBlock,
    source: 'google_sheets',
  }));

  monthSettingRows.push({
    key: `sheet_month_${monthKey}`,
    value: {
      sheetName: parsed.sheetName,
      monthKey,
      schedules: monthSchedules,
      updatedAt: new Date().toISOString(),
    },
    updated_at: new Date().toISOString(),
    updated_by: 'google_sheets_auto',
  });
  syncedMonths.push(monthKey);

  // 날짜 지정 예약 누적 (최신 월 탭의 수정사항이 이전 월의 예고보다 우선되도록 나중에 덮어씀)
  for (const d of parsed.datedReservations) {
    const slotKey = `${d.weekId}|${d.dayId}|${d.key}`;
    if (protectedSlots.has(slotKey)) continue;
    allDatedMap.set(slotKey, {
      key: d.key,
      week_id: d.weekId,
      day_id: d.dayId,
      team_id: d.teamId || 'external',
      team_name: d.teamName,
      team_key: d.teamId === 'external' ? `sheet:${d.teamName}` : d.teamId,
      user_id: 'google_sheets',
      user_name: d.teacherName || d.department || '구글 시트',
      leader_name: d.teacherName || '',
      applicant_name: d.sheetOwner || `구글 시트(${parsed.sheetName})`,
      room: d.room,
      hour: d.hour,
      status: 'approved',
      is_fixed: false,
      note: d.note || '',
      lesson_name: d.teamName,
      memo: '',
      sheet_color: d.sheetColor || '',
      sheet_owner: d.sheetOwner || '',
      department: d.department || '',
      dept_mode: 'team',
      updated_by: 'google_sheets_auto',
    });
  }

  // 가장 최신 월을 fixed_schedules(sheet-common-*) 로 사용
  if (idx === monthsList.length - 1) {
    latestSheetName = parsed.sheetName;
    latestFixedRows = combined.map(f => ({
      id: `sheet-common-${f.dayId}-${f.room}-${f.startHour}-${f.endHour}`.replace(/\//g, '_'),
      day: f.dayId,
      team_id: f.teamId || 'external',
      team_name: f.teamName,
      room: f.room,
      start_hour: f.startHour,
      end_hour: f.endHour,
      data: {
        note: f.note || '',
        createdBy: `구글 시트(${parsed.sheetName})`,
        leaderName: f.teacherName || '',
        userName: f.teacherName || '',
        sheetColor: f.sheetColor || '',
        sheetOwner: f.sheetOwner || '',
        department: f.department || '',
        strikethrough: !!f.strikethrough,
        isDeptBlock: !!f.isDeptBlock,
        source: 'google_sheets',
        teamKey: f.teamId === 'external' ? `sheet:${f.teamName}` : f.teamId,
      },
    }));
  }
}

const allDatedRows = Array.from(allDatedMap.values());
console.log(`=== 다중 월 동기화 요약 (${apply ? 'APPLY' : 'DRY-RUN'}) ===`);
console.log(`- 대상 월: ${syncedMonths[0]} ~ ${syncedMonths[syncedMonths.length - 1]} (${syncedMonths.length}개월)`);
console.log(`- 월별 정규 스냅샷 (app_settings): ${monthSettingRows.length}건`);
console.log(`- 최신 월(${latestSheetName}) 공통 고정일정 (fixed_schedules): ${latestFixedRows.length}건`);
console.log(`- 전체 날짜 지정 예약 (reservations): ${allDatedRows.length}건`);

if (!apply) process.exit(0);

// 1) 월별 스냅샷 저장 (한 번에 5개월씩)
await upsertChunks('app_settings', 'key', monthSettingRows, 5);

// 2) 최신 월 fixed_schedules 갱신 (수동 고정일정 보존)
await sbReq('fixed_schedules?id=like.sheet-common-*', 'DELETE');
await upsertChunks('fixed_schedules', 'id', latestFixedRows, 100);

// 3) 기존 시트 출처 예약(user_id=google_sheets) 정리 후 최신 파싱 결과로 재업서트 (웹/앱 수동 예약 100% 보존)
await sbReq('reservations?user_id=eq.google_sheets', 'DELETE');
await upsertChunks('reservations', 'week_id,day_id,key', allDatedRows, 200);

// 4) google_sheets_config 를 AUTO 모드로 업데이트
let existingCfg = {};
try {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/app_settings?key=eq.google_sheets_config&select=value`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  });
  const j = await r.json();
  if (j?.[0]?.value) existingCfg = j[0].value;
} catch {}

await sbReq('app_settings?on_conflict=key', 'POST', [{
  key: 'google_sheets_config',
  value: {
    ...existingCfg,
    spreadsheetId,
    activeTabName: 'AUTO',
    autoSync: true,
    syncedMonths,
    latestMonthTab: latestSheetName,
    colorMap: { ...DEFAULT_SHEET_COLOR_MAP, ...(existingCfg.colorMap || {}) },
    lastSyncedAt: new Date().toISOString(),
  },
  updated_at: new Date().toISOString(),
  updated_by: 'google_sheets_auto',
}]);

console.log('\n✅ 이전 월 포함 전체 자동동기화 반영 완료!');
