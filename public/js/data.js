import { supabase, dbGet, dbGetMany } from './supabase.js';
import S from './state.js';
import { DEFAULT_TEAMS } from './constants.js';
import { getWeekDateRange } from './utils.js';
import { buildMergedReservations } from './ui.js';
import { setupPresence, subscribePresence } from './presence.js';
import { subscribeNotifications } from './notifications.js';

// ── 변환 함수 ─────────────────────────────────────────────────
function rowToReservation(row) {
    const isWebmaker = row.user_id === 'webmaker_home' || String(row.updated_by || '').startsWith('webmaker:');
    const webmakerId = isWebmaker ? String(row.updated_by || '').replace(/^webmaker:/, '') : '';
    return {
        id: row.id,
        teamId: row.team_id,
        teamName: row.team_name,
        teamKey: row.team_key || row.team_id || '',
        userId: row.user_id,
        userName: row.user_name,
        leaderName: row.leader_name || row.user_name || '',
        applicantName: row.applicant_name || row.user_name || '',
        room: row.room,
        hour: row.hour,
        status: row.status || 'approved',
        coTeamIds: row.co_team_ids || [],
        isFixed: row.is_fixed || false,
        comments: row.comments || [],
        note: row.note || '',
        approvedBy: row.approved_by || '',
        lessonName: row.lesson_name || '',
        memo: row.memo || '',
        sheetColor: row.sheet_color || '',
        sheetOwner: row.sheet_owner || '',
        updatedBy: row.updated_by || '',
        department: row.department || '',
        deptMode: row.dept_mode || 'team',
        reserveDept: !!row.reserve_dept,
        source: row.source || (isWebmaker ? 'webmaker' : 'internal'),
        externalPlatform: row.external_platform || (isWebmaker ? '홈페이지(다힘)' : ''),
        webmakerId,
        locked: !!row.locked,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

function rowToRequest(row) {
    return {
        id: row.id,
        weekId: row.week_id,
        dayId: row.day_id,
        key: row.key,
        teamId: row.team_id,
        teamName: row.team_name,
        teamKey: row.team_key || row.team_id || '',
        userId: row.user_id,
        userName: row.user_name,
        leaderName: row.leader_name || row.user_name || '',
        applicantName: row.applicant_name || row.user_name || '',
        department: row.department || '',
        deptMode: row.dept_mode || 'team',
        coTeamIds: row.co_team_ids || [],
        lessonName: row.lesson_name || '',
        note: row.note || '',
        memo: row.memo || '',
        status: row.status || 'pending',
        decidedBy: row.decided_by || '',
        decidedAt: row.decided_at,
        createdAt: row.created_at,
    };
}

function rowToFixedSchedule(row) {
    const d = row.data || {};
    return {
        id: row.id,
        teamId: row.team_id,
        teamName: row.team_name,
        teamKey: d.teamKey || (row.team_id === 'external' ? `sheet:${row.team_name}` : row.team_id),
        day: row.day,
        room: row.room,
        startHour: row.start_hour,
        endHour: row.end_hour,
        hour: row.hour || '',
        note: d.note || '',
        createdBy: d.createdBy || '',
        leaderName: d.leaderName || '',
        userName: d.userName || d.leaderName || '',
        sheetColor: d.sheetColor || '',
        sheetOwner: d.sheetOwner || '',
        department: d.department || '',
        strikethrough: !!d.strikethrough,
        source: d.source || 'internal',
        isDeptBlock: !!d.isDeptBlock,
    };
}

function rowToTeam(row) {
    const def = DEFAULT_TEAMS.find(t => t.id === row.id);
    return {
        ...(def ? { bg: def.bg, text: def.text, border: def.border, hex: def.hex, hexText: def.hexText } : {}),
        id: row.id,
        name: row.name,
        fullType: row.full_type,
        schedule: row.team_schedule,
        typicalRooms: row.typical_rooms || [],
        bg: row.bg || (def && def.bg) || '',
        text: row.text_class || (def && def.text) || '',
        border: row.border_class || (def && def.border) || '',
        hex: row.hex || (def && def.hex) || '',
        hexText: row.hex_text || (def && def.hexText) || '',
        leaderId: row.leader_id || '',
        leaderIds: row.leader_ids || [],
        slackWebhookUrl: row.slack_webhook_url || '',
        deptConfig: row.dept_config || { enabled: false, list: [], reserveByDept: false },
    };
}

function rowToRoomBlock(row) {
    const data = row.data || {};
    return {
        id: row.id,
        room: row.room,
        day: row.day,
        startHour: row.start_hour,
        endHour: row.end_hour,
        reason: row.reason || '',
        allowedTeamId: data.allowedTeamId || '',
        allowedTeams: row.allowed_teams || [],
        allowedUserIds: data.allowedUserIds || [],
        allowedUserNames: data.allowedUserNames || [],
        customLabel: data.customLabel || '',
        note: data.note || row.reason || '',
        blockedBy: row.blocked_by || '',
        createdAt: row.created_at,
    };
}

// ==================== DATA ====================
async function initData() {
    loadTeamsFromDB();
    subscribeToFixedSchedules();
    subscribeToReservations();
    subscribeToRequests();
    subscribeToActivityLogs();
    subscribeRoomBlocks();
    subscribeWebmakerBlocks();
    await setupPresence();
    subscribePresence();
    subscribeNotifications();
}

function clearAllSubscriptions() {
    if (S.unsubFixed) { S.unsubFixed(); S.unsubFixed = null; }
    if (S.unsubReservations) { S.unsubReservations(); S.unsubReservations = null; }
    if (S.unsubRequests) { S.unsubRequests(); S.unsubRequests = null; }
    if (S.unsubLogs) { S.unsubLogs(); S.unsubLogs = null; }
    if (S.unsubPresence) { S.unsubPresence(); S.unsubPresence = null; }
    if (S.unsubNotifications) { S.unsubNotifications(); S.unsubNotifications = null; }
    if (S.unsubRoomBlocks) { S.unsubRoomBlocks(); S.unsubRoomBlocks = null; }
    if (S.unsubWebmakerBlocks) { S.unsubWebmakerBlocks(); S.unsubWebmakerBlocks = null; }
    if (S.presenceInterval) { clearInterval(S.presenceInterval); S.presenceInterval = null; }
    S.sheetTeamId = null;
    S.reservationsLoaded = S.requestsLoaded = S.scheduleLoadError = null;
    S.rawReservations = {};
    S.reservations = {};
    S.requests = {};
    S.fixedSchedules = [];
    S.activityLogs = [];
    S.roomBlocks = [];
    S.webmakerHolidays = [];
    S.webmakerHolidayTimes = [];
    S.onlineCount = 0;
    S.unreadNotifCount = 0;
}

// 월별 시트 정규 시간표 캐시 (app_settings key: sheet_month_YYYY-MM)
const _monthlySheetCache = new Map();
const _monthlySheetInflight = new Map();
const _DAY_OFFSET = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

function getActiveMonthKey() {
    if (!S.currentWeekId) return '';
    try {
        const { start } = getWeekDateRange(S.currentWeekId);
        const dt = new Date(start);
        dt.setDate(start.getDate() + (_DAY_OFFSET[S.activeDay] ?? 0));
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    } catch { return ''; }
}

function ensureMonthlySheetLoaded(monthKey) {
    if (!monthKey || _monthlySheetCache.has(monthKey) || _monthlySheetInflight.has(monthKey)) return;
    const p = dbGet('app_settings', { key: `sheet_month_${monthKey}` })
        .then(row => {
            const items = Array.isArray(row?.value?.schedules) ? row.value.schedules : null;
            _monthlySheetCache.set(monthKey, items);
            _monthlySheetInflight.delete(monthKey);
            if (items && getActiveMonthKey() === monthKey) {
                updateMergedReservationsAndRender();
            }
        })
        .catch(() => {
            _monthlySheetCache.set(monthKey, null);
            _monthlySheetInflight.delete(monthKey);
        });
    _monthlySheetInflight.set(monthKey, p);
}

function updateMergedReservationsAndRender() {
    const monthKey = getActiveMonthKey();
    ensureMonthlySheetLoaded(monthKey);
    const monthItems = monthKey ? _monthlySheetCache.get(monthKey) : null;
    let df;
    if (Array.isArray(monthItems) && monthItems.length > 0) {
        // 해당 월의 시트 정규 시간표 + 수동 등록 고정일정(non-sheet) 결합
        const manualFixed = S.fixedSchedules.filter(fs => fs.day === S.activeDay && fs.source !== 'google_sheets');
        const monthFixed = monthItems.filter(fs => fs.day === S.activeDay);
        df = [...monthFixed, ...manualFixed];
    } else {
        // 미래 월 등 아직 시트 스냅샷이 없는 경우 최신 월 공통 고정일정 폴백
        df = S.fixedSchedules.filter(fs => fs.day === S.activeDay);
    }
    S.reservations = buildMergedReservations(S.rawReservations, df);
    window.renderTable && window.renderTable();
    // 모바일 간편모드의 시간 목록도 같은 데이터를 쓰므로 함께 갱신(실시간 반영).
    window.renderSimpleStep3 && window.renderSimpleStep3();
    if (S.selectedReservationContext) window.refreshDetailComments?.();
}

function subscribeToReservations() {
    if (S.unsubReservations) { S.unsubReservations(); S.unsubReservations = null; }

    let prevRaw = {};

    const { currentWeekId, activeDay, currentUser } = S;
    const date = getActiveDateISO();
    if (S.reservationsLoaded !== date) {
        S.reservationsLoaded = null;
        S.rawReservations = {};
    }
    S.scheduleLoadError = null;
    const handleRows = ({ data: rows, error }) => {
        if (S.currentWeekId !== currentWeekId || S.activeDay !== activeDay || S.currentUser !== currentUser || S.unsubReservations !== unsubscribe) return;
        if (error || !rows) {
            S.reservationsLoaded = null;
            S.scheduleLoadError = date;
            window.dispatchEvent(new Event('schedule:rows'));
            return;
        }
        S.reservationsLoaded = date;
        const newRaw = {};
        rows.forEach(row => { newRaw[row.key] = rowToReservation(row); });

        // 강제 취소 감지
        for (const key of Object.keys(prevRaw)) {
            if (!newRaw[key]) {
                const deleted = prevRaw[key];
                if (!deleted.isFixed && S.currentUser && S.currentUser.role === 'user' &&
                    (S.currentUser.allowedTeams || []).length === 1 &&
                    deleted.teamId === S.currentUser.allowedTeams[0] &&
                    deleted.userId === S.currentUser.id && !window.isCancellingLocal) {
                    alert(`⚠️ 안내\n\n관리자에 의해 [${deleted.teamName}]의 예약이 강제 취소되었습니다.\n\n시간: ${S.activeDay.toUpperCase()}요일 ${key.split('-')[0]}`);
                }
            }
        }
        prevRaw = newRaw;
        S.rawReservations = newRaw;
        updateMergedReservationsAndRender();
    };

    // week_id 기준으로 채널 구독 (free tier: 단일 컬럼 필터)
    const channel = supabase.channel(`res-${S.currentWeekId}-${S.activeDay}`)
        .on('postgres_changes', {
            event: '*', schema: 'public', table: 'reservations',
            filter: `week_id=eq.${S.currentWeekId}`
        }, async () => {
            const result = await supabase.from('reservations').select('*')
                .eq('week_id', S.currentWeekId).eq('day_id', S.activeDay);
            handleRows(result);
        })
        .subscribe();

    // 초기 로드
    supabase.from('reservations').select('*')
        .eq('week_id', S.currentWeekId).eq('day_id', S.activeDay)
        .then(handleRows);

    const unsubscribe = () => supabase.removeChannel(channel);
    S.unsubReservations = unsubscribe;
}

// 승인 대기 신청(reservation_requests) 구독. pending 만 S.requests[key] 배열로 병합한다.
function subscribeToRequests() {
    if (S.unsubRequests) { S.unsubRequests(); S.unsubRequests = null; }

    const { currentWeekId, activeDay, currentUser } = S;
    const date = getActiveDateISO();
    if (S.requestsLoaded !== date) {
        S.requestsLoaded = null;
        S.requests = {};
    }
    S.scheduleLoadError = null;
    const handleRows = ({ data: rows, error }) => {
        if (S.currentWeekId !== currentWeekId || S.activeDay !== activeDay || S.currentUser !== currentUser || S.unsubRequests !== unsubscribe) return;
        if (error || !rows) {
            S.requestsLoaded = null;
            S.scheduleLoadError = date;
            window.dispatchEvent(new Event('schedule:rows'));
            return;
        }
        S.requestsLoaded = date;
        const map = {};
        (rows || []).forEach(row => {
            const r = rowToRequest(row);
            if (r.status !== 'pending') return;
            if (!map[r.key]) map[r.key] = [];
            map[r.key].push(r);
        });
        S.requests = map;
        updateMergedReservationsAndRender();
    };

    const channel = supabase.channel(`req-${S.currentWeekId}-${S.activeDay}`)
        .on('postgres_changes', {
            event: '*', schema: 'public', table: 'reservation_requests',
            filter: `week_id=eq.${S.currentWeekId}`
        }, async () => {
            const result = await supabase.from('reservation_requests').select('*')
                .eq('week_id', S.currentWeekId).eq('day_id', S.activeDay);
            handleRows(result);
        })
        .subscribe();

    // 초기 로드
    supabase.from('reservation_requests').select('*')
        .eq('week_id', S.currentWeekId).eq('day_id', S.activeDay)
        .then(handleRows);

    const unsubscribe = () => supabase.removeChannel(channel);
    S.unsubRequests = unsubscribe;
}

function subscribeToFixedSchedules() {
    if (S.unsubFixed) { S.unsubFixed(); S.unsubFixed = null; }
    const load = async () => {
        try {
            const rows = await dbGetMany('fixed_schedules', {});
            S.fixedSchedules = rows.map(rowToFixedSchedule);
            updateMergedReservationsAndRender();
        } catch (err) { console.error('고정 일정 로드 실패:', err); }
    };
    // 고정일정 및 월별 시트 스냅샷 변경을 실시간 반영
    const channel = supabase.channel('fixed-schedules-all')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'fixed_schedules' }, load)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, (payload) => {
            const k = payload?.new?.key || payload?.old?.key || '';
            if (k.startsWith('sheet_month_')) {
                _monthlySheetCache.delete(k.replace('sheet_month_', ''));
                updateMergedReservationsAndRender();
            }
        })
        .subscribe();
    load();
    S.unsubFixed = () => supabase.removeChannel(channel);
}

function subscribeToActivityLogs() {
    if (S.unsubLogs) return;
    let interval;
    async function fetchLogs() {
        try {
            const rows = await dbGetMany('activity_logs', {}, { orderBy: 'created_at', asc: false, limit: 20 });
            S.activityLogs = rows.map(r => ({
                id: r.id,
                action: r.log_type,
                target: r.action,
                userId: r.user_id,
                username: r.user_name,
                displayName: (r.data && r.data.displayName) || r.user_name,
                userRole: (r.data && r.data.userRole) || '',
                before: (r.data && r.data.before) || null,
                after: (r.data && r.data.after) || null,
                timestamp: r.created_at,
            }));
            window.renderSideLogs && renderSideLogs();
        } catch (err) { console.error('활동 로그 로드 실패:', err); }
    }
    fetchLogs();
    interval = setInterval(fetchLogs, 120000);
    S.unsubLogs = () => clearInterval(interval);
}

function subscribeRoomBlocks() {
    if (S.unsubRoomBlocks) { S.unsubRoomBlocks(); S.unsubRoomBlocks = null; }

    const channel = supabase.channel('room-blocks-all')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'room_blocks' }, async () => {
            const { data } = await supabase.from('room_blocks').select('*');
            S.roomBlocks = (data || []).map(rowToRoomBlock);
            window.renderTable && renderTable();
            if (!document.getElementById('room-block-modal')?.classList.contains('hidden')) {
                window.renderRoomBlockList && renderRoomBlockList();
            }
        })
        .subscribe();

    // 초기 로드
    supabase.from('room_blocks').select('*').then(({ data }) => {
        S.roomBlocks = (data || []).map(rowToRoomBlock);
        window.renderTable && renderTable();
    });

    S.unsubRoomBlocks = () => supabase.removeChannel(channel);
}

function getRoomBlock(hour, room) {
    const h = parseInt(hour);
    return S.roomBlocks.find(b =>
        b.room === room &&
        b.day === S.activeDay &&
        parseInt(b.startHour) <= h &&
        parseInt(b.endHour) > h
    ) || null;
}

async function loadTeamsFromDB() {
    try {
        const rows = await dbGetMany('teams', {});
        if (rows.length > 0) {
            S.TEAMS = rows.map(rowToTeam);
            S.TEAMS.sort((a, b) => {
                const indexA = DEFAULT_TEAMS.findIndex(t => t.id === a.id);
                const indexB = DEFAULT_TEAMS.findIndex(t => t.id === b.id);
                if (indexA !== -1 && indexB !== -1) return indexA - indexB;
                if (indexA !== -1) return -1;
                if (indexB !== -1) return 1;
                return a.name.localeCompare(b.name);
            });
        }
    } catch (e) { /* DEFAULT_TEAMS 유지 */ }
    window.renderTeamSelectors && renderTeamSelectors();
    window.renderTeamColorLegend && renderTeamColorLegend();
    window.renderTable && renderTable();
}

function getActiveDateISO() {
    if (!S.currentWeekId) return '';
    try {
        const { start } = getWeekDateRange(S.currentWeekId);
        const dt = new Date(start);
        dt.setDate(start.getDate() + (_DAY_OFFSET[S.activeDay] ?? 0));
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    } catch { return ''; }
}

function subscribeWebmakerBlocks() {
    if (S.unsubWebmakerBlocks) { S.unsubWebmakerBlocks(); S.unsubWebmakerBlocks = null; }
    const load = async () => {
        try {
            const row = await dbGet('app_settings', { key: 'webmaker_blocks' });
            const val = row?.value || {};
            S.webmakerHolidays = Array.isArray(val.holidays) ? val.holidays : [];
            S.webmakerHolidayTimes = Array.isArray(val.holidayTimes) ? val.holidayTimes : [];
            window.renderTable && renderTable();
        } catch {}
    };
    const channel = supabase.channel('webmaker-blocks-rt')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings', filter: 'key=eq.webmaker_blocks' }, load)
        .subscribe();
    load();
    S.unsubWebmakerBlocks = () => supabase.removeChannel(channel);
}

function getWebmakerBlock(hour, room) {
    const dateISO = getActiveDateISO();
    if (!dateISO || !room) return null;
    const normRoom = String(room).replace(/\s+/g, '');
    const hol = (S.webmakerHolidays || []).find(h => h.date === dateISO && String(h.room || '').replace(/\s+/g, '') === normRoom);
    if (hol) return { type: 'holiday', label: '휴일 (홈페이지)', content: hol.category || '', id: hol.id };
    const ht = (S.webmakerHolidayTimes || []).find(h => h.date === dateISO && h.hour === hour && String(h.room || '').replace(/\s+/g, '') === normRoom);
    if (ht) return { type: 'holiday_time', label: '휴일시간 (홈페이지)', content: ht.content || ht.time || '', id: ht.id };
    return null;
}

export {
    initData, clearAllSubscriptions, updateMergedReservationsAndRender,
    subscribeToReservations, subscribeToRequests, subscribeToFixedSchedules, subscribeToActivityLogs,
    subscribeRoomBlocks, getRoomBlock, subscribeWebmakerBlocks, getWebmakerBlock, getActiveDateISO, loadTeamsFromDB,
    rowToReservation, rowToRequest, rowToFixedSchedule, rowToTeam, rowToRoomBlock
};
