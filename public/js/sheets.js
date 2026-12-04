import S from './state.js';
import { db, doc, getDoc } from './firebase.js';
import { dbGet } from './supabase.js';
import { getWeekDateRange } from './utils.js';

// ==================== GOOGLE SHEETS SYNC ====================
let _sheetsConfigCache = null;

// 시트 설정 로드: env.js → Supabase app_settings(google_sheets_config) → Firestore system_settings/google_sheets 순으로 조회
async function getSheetsConfig() {
    if (_sheetsConfigCache !== null) return _sheetsConfigCache;
    if (window.ENV?.GAS_WEB_APP_URL) {
        _sheetsConfigCache = {
            gasWebAppUrl: window.ENV.GAS_WEB_APP_URL,
            activeTabName: window.ENV.GAS_ACTIVE_TAB || '',
            apiToken: window.ENV.GAS_API_TOKEN || '',
        };
        return _sheetsConfigCache;
    }
    try {
        const sbRow = await dbGet('app_settings', { key: 'google_sheets_config' });
        if (sbRow?.value?.gasWebAppUrl) {
            _sheetsConfigCache = sbRow.value;
            return _sheetsConfigCache;
        }
    } catch {}
    try {
        const snap = await getDoc(doc(db, 'system_settings', 'google_sheets'));
        _sheetsConfigCache = snap.exists() ? (snap.data() || {}) : {};
    } catch { _sheetsConfigCache = {}; }
    return _sheetsConfigCache;
}

function resolveDateMeta(weekId, dayId) {
    const dayIdxMap = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
    const korShort = ['월', '화', '수', '목', '금', '토', '일'];
    const offset = dayIdxMap[dayId];
    if (!weekId || offset === undefined) return { dateStr: '', monthTab: '' };
    try {
        const { start } = getWeekDateRange(weekId);
        const dt = new Date(start);
        dt.setDate(start.getDate() + offset);
        const y = dt.getFullYear();
        const m = dt.getMonth() + 1;
        const d = dt.getDate();
        return {
            dateStr: `${m}/${d}(${korShort[offset]})`,
            dateISO: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
            monthTab: `${y}년 ${m}월`,
        };
    } catch {
        return { dateStr: '', dateISO: '', monthTab: '' };
    }
}

async function syncGoogleSheets(action, day, time, room, teamName, userName, note, extra = {}) {
    try {
        const cfg = await getSheetsConfig();
        if (!cfg?.gasWebAppUrl) return;

        const dayMap = { mon: '월요일', tue: '화요일', wed: '수요일', thu: '목요일', fri: '금요일', sat: '토요일', sun: '일요일' };
        const weekId = extra.weekId || S.currentWeekId || '';
        const { dateStr, dateISO, monthTab } = resolveDateMeta(weekId, day);
        const cfgTab = (cfg.activeTabName && cfg.activeTabName !== 'AUTO') ? cfg.activeTabName : '';
        const startH = parseInt(String(time || '').split(':')[0], 10);
        const endH = extra.endHour
            ? parseInt(String(extra.endHour).split(':')[0], 10)
            : (Number.isFinite(startH) ? Math.min(22, startH + 1) : NaN);
        const timeRange = (Number.isFinite(startH) && Number.isFinite(endH) && endH > startH)
            ? `${startH}~${endH}시`
            : '';
        const payload = {
            action,
            apiToken: cfg.apiToken || '',
            weekId,
            dayId: day,
            day: dayMap[day] || day,
            dateStr: extra.dateStr || dateStr,
            dateISO: extra.dateISO || dateISO,
            time,
            endHour: extra.endHour || (Number.isFinite(endH) ? `${String(endH).padStart(2, '0')}:00` : ''),
            timeRange,
            room,
            teamName: teamName || '',
            userName: userName || '',
            leaderName: extra.leaderName || userName || '',
            note: note || '',
            // AUTO 모드(기본)에서는 예약 날짜 기준 'YYYY년 M월' 탭으로 자동 라우팅
            activeTabName: extra.activeTabName || cfgTab || monthTab || 'AUTO',
        };

        fetch(cfg.gasWebAppUrl, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).catch(err => console.error('구글 시트 동기화 전송 에러:', err));

    } catch (err) {
        console.error('구글 시트 연동 실패:', err);
    }
}

// 응답 JSON이 필요한 Apps Script API 호출 (CORS 프리플라이트 없이 text/plain POST 사용)
async function callGasApi(payload) {
    const cfg = await getSheetsConfig();
    if (!cfg?.gasWebAppUrl) throw new Error('Apps Script 웹 앱 URL이 설정되지 않았습니다.');
    const body = JSON.stringify({ apiToken: cfg.apiToken || '', ...payload });
    const res = await fetch(cfg.gasWebAppUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
    });
    const text = await res.text();
    try {
        return JSON.parse(text);
    } catch {
        throw new Error('Apps Script 응답 파싱 실패: ' + text.slice(0, 120));
    }
}

export { syncGoogleSheets, getSheetsConfig, callGasApi };
