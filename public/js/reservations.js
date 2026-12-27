import { supabase, dbInsert, dbUpsert, dbUpdate, dbDelete, dbGet, dbGetMany, dbRpc } from './supabase.js';
import S from './state.js';
import { openStaffSlot } from './staff-layout.js';
import { HOURS, ALL_ROOMS, DAYS, FEATURES } from './constants.js';
import { esc, getTeam, getTeamLeaderName, isAdmin, isSameBookingGroup, koErr } from './utils.js';
import { showToast, showModal, hideModal, showConfirm, expandHourRange, setupPersonTagInput, setupTagInput } from './ui.js';
import { addActivityLog } from './logging.js';
import { syncGoogleSheets, callGasApi } from './sheets.js';
import { dispatchKioskWebhook } from './webhooks.js';
import { sendMentionNotifications } from './notifications.js';
import { updateMergedReservationsAndRender, rowToReservation } from './data.js';

// ── helpers ──────────────────────────────────────────────────
function resRowPayload(resData, weekId, dayId, key) {
    const parts = key.split('-');
    const hour = parts[0];
    const room = parts.slice(1).join('-').replace(/_/g, '/');
    return {
        key,
        week_id: weekId,
        day_id: dayId,
        team_id: resData.teamId,
        team_name: resData.teamName,
        team_key: resData.teamKey || resData.teamId,
        user_id: resData.userId,
        user_name: resData.userName,
        room: resData.room || room,
        hour: resData.hour || hour,
        status: resData.status || 'approved',
        co_team_ids: resData.coTeamIds || [],
        is_fixed: resData.isFixed || false,
        note: resData.note || '',
        comments: resData.comments || [],
        approved_by: resData.approvedBy || '',
        lesson_name: resData.lessonName || '',
        memo: resData.memo || '',
        sheet_color: resData.sheetColor || '',
        sheet_owner: resData.sheetOwner || '',
        updated_by: resData.updatedBy || '',
        department: resData.department || '',
        dept_mode: resData.deptMode || 'team',
        applicant_name: resData.applicantName || resData.userName || '',
        leader_name: resData.leaderName || resData.userName || '',
    };
}

// reservation_requests 테이블 insert payload (승인 대기 신청). status는 항상 pending.
function requestRowPayload(reqData, weekId, dayId, key) {
    return {
        week_id: weekId,
        day_id: dayId,
        key,
        team_id: reqData.teamId,
        team_name: reqData.teamName,
        team_key: reqData.teamKey || reqData.teamId,
        user_id: reqData.userId,
        user_name: reqData.userName,
        department: reqData.department || '',
        dept_mode: reqData.deptMode || 'team',
        applicant_name: reqData.applicantName || reqData.userName || '',
        leader_name: reqData.leaderName || reqData.userName || '',
        co_team_ids: reqData.coTeamIds || [],
        lesson_name: reqData.lessonName || '',
        note: reqData.note || '',
        memo: reqData.memo || '',
        status: 'pending',
    };
}

function isValidHexColor(c) { return /^#[0-9a-fA-F]{6}$/.test(c); }

// ── 연합활동(동아리 2개 이상) 선택 UI ───────────────────────────
// 주최 동아리는 S.selectedTeamId. 여기서 고르는 것은 '참여' 동아리이며 개수 제한이 없다.
function coTeamRows() {
    // select 로 한정해야 한다: custom-select.js 가 select 의 클래스를 <button>에도 복사하므로
    // 클래스만으로 조회하면 버튼까지 매칭되어 버튼 innerHTML 이 깨진다.
    return Array.from(document.querySelectorAll('#bm-coteam-rows select.bm-coteam-sel'));
}

// 현재 선택된 참여 동아리 id 목록(중복/빈값/주최 동아리 제외).
function getCoTeamIds() {
    const check = document.getElementById('bm-coteam-check');
    if (!check?.checked) return [];
    const out = [];
    coTeamRows().forEach(sel => {
        const v = sel.value;
        if (v && v !== S.selectedTeamId && !out.includes(v)) out.push(v);
    });
    return out;
}

// 한 행의 옵션 목록. 주최 동아리와 '다른 행에서 이미 고른' 팀은 제외한다.
function coTeamOptionsFor(selectEl) {
    const taken = coTeamRows()
        .filter(s => s !== selectEl)
        .map(s => s.value)
        .filter(Boolean);
    const opts = ['<option value="">동아리 선택...</option>'];
    S.TEAMS.forEach(t => {
        if (t.id === S.selectedTeamId) return;
        if (taken.includes(t.id)) return;
        const sel = selectEl.value === t.id ? ' selected' : '';
        opts.push(`<option value="${esc(t.id)}"${sel}>${esc(t.name)}</option>`);
    });
    return opts.join('');
}

// 모든 행의 옵션을 다시 그린다(한 행에서 고르면 다른 행에서 그 팀이 사라지도록).
function refreshCoTeamOptions() {
    coTeamRows().forEach(sel => {
        const cur = sel.value;
        sel.innerHTML = coTeamOptionsFor(sel);
        if (cur) sel.value = cur;
        // 커스텀 셀렉트 위젯이 라벨을 다시 읽도록 알림
        sel.dispatchEvent(new Event('cs-refresh', { bubbles: true }));
    });
    updateCoTeamSummary();
}

function updateCoTeamSummary() {
    const out = document.getElementById('bm-coteam-summary');
    if (!out) return;
    const ids = getCoTeamIds();
    const host = S.selectedTeamId ? getTeam(S.selectedTeamId) : null;
    if (!ids.length) { out.textContent = ''; out.classList.add('hidden'); return; }
    const names = [host?.name, ...ids.map(id => getTeam(id)?.name || id)].filter(Boolean);
    out.textContent = `표시명: ${names.join(' + ')}`;
    out.classList.remove('hidden');
}

function addCoTeamRow() {
    const wrap = document.getElementById('bm-coteam-rows');
    if (!wrap) return;
    const row = document.createElement('div');
    row.className = 'flex items-center gap-1.5 bm-coteam-row';
    row.innerHTML = `
        <select class="bm-coteam-sel flex-1 min-w-0 px-3 py-2 text-sm border border-violet-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-400 bg-white"></select>
        <button type="button" class="bm-coteam-del shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-violet-400 hover:text-red-500 hover:bg-red-50 transition-colors" aria-label="삭제">&times;</button>`;
    wrap.appendChild(row);
    const sel = row.querySelector('select.bm-coteam-sel');
    sel.innerHTML = coTeamOptionsFor(sel);
    sel.addEventListener('change', refreshCoTeamOptions);
    row.querySelector('.bm-coteam-del').addEventListener('click', () => { row.remove(); refreshCoTeamOptions(); });
    refreshCoTeamOptions();
}

// 모달을 열 때마다 연합활동 영역을 초기 상태로 되돌린다.
function resetCoTeamUI() {
    const check = document.getElementById('bm-coteam-check');
    const wrap = document.getElementById('bm-coteam-wrap');
    const rows = document.getElementById('bm-coteam-rows');
    const hostEl = document.getElementById('bm-coteam-host');
    if (rows) rows.innerHTML = '';
    if (check) check.checked = false;
    wrap?.classList.add('hidden');
    if (hostEl) {
        const host = S.selectedTeamId ? getTeam(S.selectedTeamId) : null;
        hostEl.textContent = host ? host.name : '활동단 미선택';
    }
    updateCoTeamSummary();
}

// 체크박스/추가 버튼 배선. 모달 요소는 재사용되므로 1회만 건다.
function wireCoTeamUI() {
    const check = document.getElementById('bm-coteam-check');
    const addBtn = document.getElementById('bm-coteam-add');
    if (check && !check.dataset.wired) {
        check.dataset.wired = '1';
        check.addEventListener('change', () => {
            const wrap = document.getElementById('bm-coteam-wrap');
            wrap?.classList.toggle('hidden', !check.checked);
            if (check.checked && coTeamRows().length === 0) addCoTeamRow();
            updateCoTeamSummary();
        });
    }
    if (addBtn && !addBtn.dataset.wired) {
        addBtn.dataset.wired = '1';
        addBtn.addEventListener('click', addCoTeamRow);
    }
}

// 연합활동이면 team_name 을 "주최 + 참여1 + 참여2" 로 만든다.
// 시트/엑셀/아카이브가 team_name 만 읽으므로 이 표기를 유지해야 호환된다.
function composeTeamName(hostTeam, coTeamIds, department = '', { reserveByDept = false, deptMode = 'team' } = {}) {
    const hostLabel = department && reserveByDept ? `${hostTeam.name}/${department}` : hostTeam.name;
    const label = deptMode === 'dept' && department ? `${hostTeam.name}/${department}` : hostLabel;
    if (!coTeamIds || !coTeamIds.length) return label;
    const names = coTeamIds.map(id => getTeam(id)?.name).filter(Boolean);
    return [label, ...names].join(' + ');
}

function composeTeamKey(hostTeam, coTeamIds, department = '', { reserveByDept = false, deptMode = 'team' } = {}) {
    const hostKey = deptMode === 'dept' && department ? `${hostTeam.id}__${department}` : (department && reserveByDept ? `${hostTeam.id}__${department}` : hostTeam.id);
    if (!coTeamIds || !coTeamIds.length) return hostKey;
    return [hostKey, ...coTeamIds].join('+');
}

// 선착순 동시 클릭 안전: DB 트랜잭션(reserve_slot)으로 1명만 성공한다.
// 자리를 잡았으면 true, 다른 사용자가 먼저 잡았으면 false.
async function claimSlot(slotRow) {
    let claimed;
    try {
        claimed = await dbRpc('reserve_slot', { p_row: slotRow });
    } catch (rpcErr) {
        // reserve_slot 함수가 아직 배포되지 않은 환경에서는 기존 방식으로 폴백.
        const existing = await dbGet('reservations', { key: slotRow.key, week_id: slotRow.week_id, day_id: slotRow.day_id });
        if (existing) return false;
        await dbInsert('reservations', slotRow);
        return true;
    }
    return !(claimed && claimed.ok === false);
}

// 표에서 한 블록으로 병합돼 보이는 연속 예약(범위 예약)의 시간대 목록. 단일 예약이면 [hour].
function getBookingGroupHours(hour, room) {
    const at = h => S.reservations[`${h}-${room}`.replace(/\//g, '_')];
    const base = at(hour);
    const idx = HOURS.indexOf(hour);
    if (!base || idx < 0) return [hour];
    let start = idx, end = idx;
    while (start > 0 && isSameBookingGroup(at(HOURS[start - 1]), base)) start--;
    while (end < HOURS.length - 1 && isSameBookingGroup(at(HOURS[end + 1]), base)) end++;
    return HOURS.slice(start, end + 1);
}

// ==================== RESERVATIONS ====================
function openBookingModal({ hour = null, room = null, isRange = false, preHour = null, preRoom = null } = {}) {
    return new Promise(resolve => {
        const modal = document.getElementById('booking-modal');
        if (!modal) { resolve(null); return; }

        const subtitle = document.getElementById('booking-modal-subtitle');
        if (subtitle) subtitle.textContent = isRange ? '범위 예약' : `${hour} · ${room}`;

        const rangeSection = document.getElementById('booking-range-section');
        rangeSection?.classList.toggle('hidden', !isRange);

        if (isRange) {
            const roomSel = document.getElementById('bm-room');
            const startSel = document.getElementById('bm-start');
            const endSel = document.getElementById('bm-end');
            if (roomSel && roomSel.options.length === 0) ALL_ROOMS.forEach(r => roomSel.appendChild(new Option(r, r)));
            if (startSel && startSel.options.length === 0) HOURS.forEach(h => { const hh = parseInt(h); startSel.appendChild(new Option(h, hh)); });
            if (endSel && endSel.options.length === 0) { for (let h = 10; h <= 22; h++) endSel.appendChild(new Option(`${String(h).padStart(2,'0')}:00`, h)); }
            const defaultStartH = preHour ? parseInt(preHour) : 9;
            if (startSel) startSel.value = String(defaultStartH);
            if (endSel) endSel.value = String(Math.min(defaultStartH + 2, 22));
            if (preRoom && roomSel) roomSel.value = preRoom;
        }

        const personInput = document.getElementById('bm-person');
        const autoTeamLeader = S.selectedTeamId ? getTeamLeaderName(getTeam(S.selectedTeamId)) : '';
        if (personInput) personInput.value = autoTeamLeader || S.currentUser?.displayName || '';

        const lessonInput = document.getElementById('bm-lesson');
        const reasonInput = document.getElementById('bm-reason');
        const memoInput = document.getElementById('bm-memo');
        const deptWrap = document.getElementById('bm-dept-wrap');
        const deptSelect = document.getElementById('bm-dept');
        const deptHint = document.getElementById('bm-dept-hint');
        const autoTeam = S.selectedTeamId ? getTeam(S.selectedTeamId) : null;
        if (lessonInput) {
            lessonInput.value = autoTeam ? autoTeam.name : '';
            if (!isAdmin()) {
                lessonInput.readOnly = true;
                lessonInput.classList.add('bg-slate-50', 'text-slate-400', 'cursor-not-allowed');
            } else {
                lessonInput.readOnly = false;
                lessonInput.classList.remove('bg-slate-50', 'text-slate-400', 'cursor-not-allowed');
            }
        }
        // 하위부서 선택지: 활동단에 부서 기능이 있을 때만 노출. '지정 안 함' 선택지 포함.
        if (deptWrap && deptSelect) {
            const dc = autoTeam?.deptConfig || { enabled: false, list: [], reserveByDept: false };
            const showDept = !!(dc.enabled && (dc.list || []).length);
            deptWrap.classList.toggle('hidden', !showDept);
            if (showDept) {
                deptSelect.innerHTML = '<option value="">지정 안 함</option>' + dc.list.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
                const presetDept = (S.currentUser.reserveDept && S.currentUser.department) ? S.currentUser.department : '';
                deptSelect.value = (presetDept && dc.list.includes(presetDept)) ? presetDept : '';
                if (deptHint) {
                    deptHint.textContent = S.currentUser.reserveDept
                        ? '이 사용자는 기본적으로 하위부서 이름으로 예약됩니다.'
                        : '필요하면 하위부서를 선택하고, 아니면 대표 활동단 이름으로 예약하세요.';
                }
            } else if (deptHint) {
                deptHint.textContent = '';
            }
        }
        // 모달 재사용 시 이전 값이 남지 않도록 둘 다 매번 초기화한다.
        if (reasonInput) reasonInput.value = '';
        if (memoInput) memoInput.value = '';

        wireCoTeamUI();
        resetCoTeamUI();

        showModal('booking-modal');
        (lessonInput || reasonInput)?.focus();

        setupPersonTagInput(document.getElementById('bm-person'));
        setupTagInput(document.getElementById('bm-memo'));

        const getResult = () => ({
            lessonName: lessonInput?.value.trim().slice(0, 30) || '',
            userName: personInput?.value.trim().slice(0, 20) || (S.currentUser?.displayName || ''),
            // 예약사유(bm-reason)는 note, 메모(bm-memo)는 memo로 명확히 분리한다.
            note: reasonInput?.value.trim().slice(0, 50) || '',
            memo: memoInput?.value.trim().slice(0, 100) || '',
            department: deptSelect?.value || '',
            coTeamIds: getCoTeamIds(),
            ...(isRange ? {
                room: document.getElementById('bm-room')?.value,
                startH: parseInt(document.getElementById('bm-start')?.value || '9'),
                endH: parseInt(document.getElementById('bm-end')?.value || '11'),
            } : { room, hour })
        });

        const submitBtn = document.getElementById('bm-submit');
        const cancelBtn = document.getElementById('bm-cancel');
        const cleanup = () => { hideModal('booking-modal'); submitBtn.removeEventListener('click', onSubmit); cancelBtn.removeEventListener('click', onCancel); modal.removeEventListener('click', onBackdrop); };
        const onSubmit = () => { cleanup(); resolve(getResult()); };
        const onCancel = () => { cleanup(); resolve(null); };
        const onBackdrop = e => { if (e.target?.dataset?.closeModal === 'booking-modal') { cleanup(); resolve(null); } };
        submitBtn.addEventListener('click', onSubmit);
        cancelBtn.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdrop);
    });
}

// Staff requests are always reviewed by the assigned room staff, regardless
// of the separate youth team's first-come/approval setting.
function openStaffSchedule(hour, room) {
    const query = new URLSearchParams({ week: S.currentWeekId, day: S.activeDay, room: room || '', hour: hour || '' });
    if (!openStaffSlot(Object.fromEntries(query))) window.location.assign('./v2/?' + query);
}
async function makeReservation(hour, room) {
    if (S.currentUser?.userType === 'staff') return openStaffSchedule(hour, room);
    if (!S.currentUser) { showToast('로그인이 필요합니다.', 'error'); return; }
    if (!S.selectedTeamId) { showToast('활동단을 선택해주세요.', 'error'); return; }
    const key = `${hour}-${room}`.replace(/\//g, '_');
    if (S.reservations[key]) { showToast('이미 예약된 시간대입니다.', 'error'); return; }
    const team = getTeam(S.selectedTeamId);
    if (!team) return;

    const bookingData = await openBookingModal({ hour, room });
    if (bookingData === null) return;
    const leaderName = getTeamLeaderName(team);
    const applicantName = bookingData.userName || S.currentUser.displayName;
    const displayUserName = leaderName || applicantName;
    const displayLeaderName = leaderName || '';

    // S.reservationApproval 이 켜져 있으면(관리자 제외) 신청 → reservation_requests 대기열.
    const isPendingFlow = S.reservationApproval && !isAdmin();
    const coTeamIds = bookingData.coTeamIds || [];
    // 하위부서 선택지에서 고른 값을 우선 사용한다. 빈 값이면 대표 활동단명으로 예약한다.
    const pickedDept = bookingData.department || '';
    const deptMode = pickedDept ? 'dept' : 'team';
    const department = (team.deptConfig?.enabled && pickedDept) ? pickedDept : '';
    const teamLabel = composeTeamName(team, coTeamIds, department, { reserveByDept: !!team.deptConfig?.reserveByDept, deptMode });
    const teamKey = composeTeamKey(team, coTeamIds, department, { reserveByDept: !!team.deptConfig?.reserveByDept, deptMode });
    const finalUserName = displayLeaderName || displayUserName;
    const resData = {
        teamId: team.id,
        teamKey,
        teamName: teamLabel,
        coTeamIds,
        userName: finalUserName,
        leaderName: displayLeaderName || '',
        applicantName: applicantName,
        userId: S.currentUser.id, isFixed: false,
        lessonName: bookingData.lessonName,
        note: bookingData.note,
        memo: bookingData.memo,
        status: isPendingFlow ? 'pending' : 'approved',
        department,
        deptMode,
        room, hour,
    };

    try {
        if (isPendingFlow) {
            // 같은 활동단이 이미 이 시간대에 신청해둔 경우 중복 방지
            const dup = (S.requests[key] || []).find(r => r.teamId === team.id);
            if (dup) throw new Error('이미 신청한 시간대입니다.');
            await dbInsert('reservation_requests', requestRowPayload(resData, S.currentWeekId, S.activeDay, key));
            await addActivityLog('예약_신청', `${S.activeDay} ${hour} ${room}`, null, resData);
            showToast(`${resData.teamName} 예약 신청 완료! 담당자 승인 후 확정됩니다.`, 'info');
        } else {
            if ((S.requests[key] || []).length) throw new Error('이 시간대는 승인 대기 중인 신청이 있습니다.');
            const won = await claimSlot(resRowPayload(resData, S.currentWeekId, S.activeDay, key));
            if (!won) throw new Error('방금 다른 사용자가 먼저 예약했어요. (선착순 마감)');
            await addActivityLog('예약_생성', `${S.activeDay} ${hour} ${room}`, null, resData);
            const logParts = [`[예약 신청] ${resData.teamName}`];
            if (coTeamIds.length) logParts.push(`연합활동 ${coTeamIds.length + 1}개 동아리`);
            if (resData.userName) logParts.push(`담당: ${resData.userName}`);
            if (resData.lessonName && resData.lessonName !== team.name) logParts.push(`수업: ${resData.lessonName}`);
            await addComment(key, logParts.join(' · '), { isLog: true });
            notifyTeamLead(team.id, '새 예약', `${S.activeDay} ${hour} ${room}`);
            showToast(`${resData.teamName} 예약 완료!`, 'success');
            // 바로 위/아래 인접 시간대에 동일 예약 그룹이 이미 있으면 전체 연속 시간대로 묶어 시트 병합 동기화
            S.rawReservations[key] = resData;
            let startIdx = HOURS.indexOf(hour);
            let endIdx = startIdx;
            while (startIdx > 0) {
                const pk = `${HOURS[startIdx - 1]}-${room}`.replace(/\//g, '_');
                if (isSameBookingGroup(S.reservations[pk] || S.rawReservations[pk], resData)) startIdx--;
                else break;
            }
            while (endIdx + 1 < HOURS.length) {
                const nk = `${HOURS[endIdx + 1]}-${room}`.replace(/\//g, '_');
                if (isSameBookingGroup(S.reservations[nk] || S.rawReservations[nk], resData)) endIdx++;
                else break;
            }
            const mergedStart = HOURS[startIdx];
            const mergedEnd = HOURS[endIdx + 1] || '22:00';
            syncGoogleSheets('reserve', S.activeDay, mergedStart, room, resData.lessonName || resData.teamName, resData.userName || S.currentUser.displayName, resData.note, {
                endHour: mergedEnd,
                leaderName: resData.leaderName || resData.userName || S.currentUser.displayName,
            });
            dispatchKioskWebhook('reservation.created', {
                room, startHour: hour, endHour: HOURS[HOURS.indexOf(hour) + 1] || '22:00',
                hours: [hour], teamId: resData.teamId, teamName: resData.teamName,
                lessonName: resData.lessonName, applicantName: resData.applicantName,
                leaderName: resData.leaderName, note: resData.note, status: resData.status,
            });
        }
    } catch (e) { showToast(koErr(e), 'error'); }
}

// 닫으면 null, 실행하면 { note, hours } 를 돌려준다.
// groupHours 가 2개 이상(범위 예약)이면 취소할 시간대를 고를 수 있고, 기본값은 전체 선택이다.
function openCancelReservationModal(hour, room, existing, action, groupHours = [hour]) {
    return new Promise(resolve => {
        const modal = document.getElementById('cancel-reservation-modal');
        const title = document.getElementById('cancel-modal-title');
        const summary = document.getElementById('cancel-modal-summary');
        const slotsWrap = document.getElementById('cancel-slots-wrap');
        const slotsList = document.getElementById('cancel-slots-list');
        const slotsAllBtn = document.getElementById('cancel-slots-all');
        const reasonWrap = document.getElementById('cancel-reason-wrap');
        const reasonInput = document.getElementById('cancel-reason-input');
        const submitBtn = document.getElementById('cancel-modal-submit');
        const closeBtn = document.getElementById('cancel-modal-close');
        const needReason = isAdmin() && (action === '예약_강제취소' || action === '고정일정_삭제');

        if (!modal || !submitBtn || !closeBtn) {
            showConfirm(`[${hour}] ${room}\n${existing.teamName} 예약을 취소하시겠습니까?`, { title: '예약 취소', okText: '취소하기', danger: true })
                .then(ok => {
                    if (!ok) { resolve(null); return; }
                    if (needReason) { const reason = prompt('강제 취소 사유(메모)를 입력해 주세요. (생략 가능, 최대 50자)'); resolve(reason === null ? null : { note: reason.trim().slice(0, 50), hours: [hour] }); }
                    else { resolve({ note: '', hours: [hour] }); }
                });
            return;
        }

        // 시간대 선택 영역이 없는 화면에서는 기존처럼 누른 시간대 1개만 취소한다.
        const pickable = groupHours.length > 1 && !!slotsWrap && !!slotsList;
        const lastHour = groupHours[groupHours.length - 1];
        const timeLabel = pickable ? `${groupHours[0]} ~ ${String(parseInt(lastHour) + 1).padStart(2, '0')}:00` : hour;
        const pickedHours = () => pickable ? Array.from(slotsList.querySelectorAll('input:checked')).map(cb => cb.value) : [hour];
        const syncSlots = () => {
            const n = pickedHours().length;
            const all = n === groupHours.length;
            submitBtn.disabled = n === 0;
            submitBtn.textContent = !pickable ? '취소 실행' : (all ? `전체 취소 (${n}개)` : `${n}개 시간대 취소`);
            if (slotsAllBtn) slotsAllBtn.textContent = all ? '전체 해제' : '전체 선택';
        };

        if (title) title.textContent = existing.isFixed ? '고정 일정 삭제' : '예약 취소';
        if (summary) summary.innerHTML = `<div class="font-bold text-slate-900">${esc(existing.teamName)}</div><div class="text-xs text-slate-500 mt-1">${esc(timeLabel)} · ${esc(room)} · ${esc(existing.userName || '예약자 없음')}</div>`;
        slotsWrap?.classList.toggle('hidden', !pickable);
        if (pickable) {
            slotsList.innerHTML = groupHours.map(h => `<label class="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"><input type="checkbox" value="${esc(h)}" checked class="accent-red-600">${esc(h)}</label>`).join('');
        }
        syncSlots();
        if (reasonWrap) reasonWrap.classList.toggle('hidden', !needReason);
        if (reasonInput) { reasonInput.value = ''; reasonInput.placeholder = needReason ? '예: 센터 행사 사용, 중복 예약 정리 등' : '취소 메모'; }
        showModal('cancel-reservation-modal');
        if (needReason && reasonInput) reasonInput.focus();

        const cleanup = result => {
            hideModal('cancel-reservation-modal');
            submitBtn.removeEventListener('click', onSubmit); closeBtn.removeEventListener('click', onClose); modal.removeEventListener('click', onBackdrop); reasonInput?.removeEventListener('keydown', onKeydown);
            slotsList?.removeEventListener('change', syncSlots); slotsAllBtn?.removeEventListener('click', onToggleAll);
            submitBtn.disabled = false;
            resolve(result);
        };
        const onSubmit = () => {
            const hours = pickedHours();
            if (!hours.length) return;
            cleanup({ note: needReason ? (reasonInput?.value || '').trim().slice(0, 50) : '', hours });
        };
        const onClose = () => cleanup(null);
        const onBackdrop = e => { if (e.target?.dataset?.closeModal === 'cancel-reservation-modal') cleanup(null); };
        const onKeydown = e => { if (e.key === 'Escape') cleanup(null); if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') onSubmit(); };
        const onToggleAll = () => {
            const check = pickedHours().length !== groupHours.length;
            slotsList.querySelectorAll('input').forEach(cb => { cb.checked = check; });
            syncSlots();
        };
        submitBtn.addEventListener('click', onSubmit);
        closeBtn.addEventListener('click', onClose);
        modal.addEventListener('click', onBackdrop);
        reasonInput?.addEventListener('keydown', onKeydown);
        slotsList?.addEventListener('change', syncSlots);
        slotsAllBtn?.addEventListener('click', onToggleAll);
    });
}

async function cancelReservation(hour, room) {
    const key = `${hour}-${room}`.replace(/\//g, '_');
    const existing = S.reservations[key];
    if (!existing || !S.currentUser) return;
    // 외부 예약 플랫폼에서 온 예약은 우리 플랫폼에서 삭제/취소할 수 없다.
    if (existing.locked || (existing.source && existing.source !== 'internal')) {
        showToast('외부 예약 플랫폼의 예약은 이곳에서 취소할 수 없어요.', 'error'); return;
    }
    if (existing.isFixed && !isAdmin()) { showToast('고정 일정은 관리자만 취소할 수 있습니다.', 'error'); return; }
    const cancel = isAdmin() || (S.currentUser.allowedTeams || []).includes(existing.teamId);
    if (!cancel) { showToast('본인 활동단 예약만 취소할 수 있습니다.', 'error'); return; }

    const forced = isAdmin() && existing.userId !== S.currentUser.id;
    const action = existing.isFixed ? '고정일정_삭제' : (forced ? '예약_강제취소' : '예약_취소');

    // 범위 예약(연속 블록)이면 취소할 시간대를 고르게 한다. 고정 일정은 일정 단위로만 삭제한다.
    const groupHours = existing.isFixed ? [hour] : getBookingGroupHours(hour, room);
    const picked = await openCancelReservationModal(hour, room, existing, action, groupHours);
    if (picked === null) return;
    const cancelNote = picked.note;

    window.isCancellingLocal = true;
    const cancelled = []; // 실제로 지워진 시간대. 중간에 실패해도 지워진 만큼은 로그·시트에 남긴다.
    let failure = null;
    try {
        if (existing.isFixed) {
            const rows = await dbGetMany('fixed_schedules', {});
            const toDelete = rows.filter(d => d.day === S.activeDay && d.room === room && expandHourRange(d.start_hour, d.end_hour).includes(hour));
            for (const d of toDelete) await dbDelete('fixed_schedules', { id: d.id });
            S.fixedSchedules = S.fixedSchedules.filter(fs =>
                !(fs.day === S.activeDay && fs.room === room && expandHourRange(fs.startHour, fs.endHour).includes(hour))
            );
            cancelled.push({ hour, res: existing });
        } else {
            const cancelLabel = forced ? '[강제 취소]' : '[예약 취소]';
            const cancelLogMsg = `${cancelLabel} ${S.currentUser.displayName || S.currentUser.username}${cancelNote ? ` · 사유: ${cancelNote}` : ''}`;
            for (const h of picked.hours) {
                const slotKey = `${h}-${room}`.replace(/\//g, '_');
                const target = S.reservations[slotKey];
                if (!target || target.isFixed) continue;
                await addComment(slotKey, cancelLogMsg, { isLog: true });
                await dbDelete('reservations', { key: slotKey, week_id: S.currentWeekId, day_id: S.activeDay });
                delete S.rawReservations[slotKey];
                cancelled.push({ hour: h, res: target });
            }
        }
    } catch (e) {
        failure = e;
    }
    try {
        updateMergedReservationsAndRender();
        for (const c of cancelled) {
            const targetDesc = `${S.activeDay} ${c.hour} ${room} [기존: ${c.res.teamName} / 예약자: ${c.res.userName}]`;
            await addActivityLog(action, targetDesc, c.res, cancelNote ? { note: cancelNote } : null);
        }
        if (cancelled.length) {
            // 홈페이지 연동 예약 취소 시 홈페이지 상태도 '신청취소'로 동기화
            const wmIdsCancelled = new Set(cancelled.filter(c => c.res?.source === 'webmaker' && c.res?.webmakerId).map(c => c.res.webmakerId));
            for (const wmId of wmIdsCancelled) {
                callGasApi({ action: 'webmakerReservationStatus', wmId, status: '신청취소' })
                    .catch(err => console.warn('홈페이지 예약취소 반영 실패:', err));
            }
            // 시트에서 기존 예약 블록 제거 후, 부분 취소로 남은 연속 시간대가 있으면 새 범위로 재반영
            const firstC = cancelled[0];
            syncGoogleSheets('cancel', S.activeDay, firstC.hour, room, firstC.res.lessonName || firstC.res.teamName, firstC.res.userName, '', {
                endHour: HOURS[HOURS.indexOf(cancelled[cancelled.length - 1].hour) + 1] || '22:00',
            });
            const remaining = groupHours.filter(h => !cancelled.some(c => c.hour === h));
            if (remaining.length > 0) {
                remaining.sort((a, b) => HOURS.indexOf(a) - HOURS.indexOf(b));
                let sH = remaining[0], prevI = HOURS.indexOf(sH);
                const flushRem = (st, lastI) => {
                    const ref = S.rawReservations[`${st}-${room}`.replace(/\//g, '_')] || firstC.res;
                    syncGoogleSheets('reserve', S.activeDay, st, room, ref.lessonName || ref.teamName, ref.userName, ref.note || '', {
                        endHour: HOURS[lastI + 1] || '22:00',
                        leaderName: ref.leaderName || ref.userName || '',
                    });
                };
                for (let i = 1; i < remaining.length; i++) {
                    const ci = HOURS.indexOf(remaining[i]);
                    if (ci === prevI + 1) prevI = ci;
                    else { flushRem(sH, prevI); sH = remaining[i]; prevI = ci; }
                }
                flushRem(sH, prevI);
            }
            notifyTeamLead(existing.teamId, '예약 취소', `${S.activeDay} ${cancelled.map(c => c.hour).join(', ')} ${room}`);
            dispatchKioskWebhook('reservation.cancelled', {
                room, hours: cancelled.map(c => c.hour), reason: cancelNote || (forced ? '관리자 강제 취소' : '예약 취소'),
                teamId: existing.teamId, teamName: existing.teamName,
            });
        }
    } catch (e) {
        failure = failure || e;
    } finally {
        window.isCancellingLocal = false;
    }
    if (failure) {
        showToast(`취소 실패: ${koErr(failure)}${cancelled.length ? ` (${cancelled.length}개는 취소됨)` : ''}`, 'error');
        return;
    }
    if (!cancelled.length) { showToast('이미 취소된 예약입니다.', 'info'); return; }
    showToast(cancelled.length > 1 ? `${cancelled.length}개 시간대 예약이 취소되었습니다.` : '예약이 취소되었습니다.', 'success');
    // 상세 패널이 보고 있던 시간대가 남아 있으면 패널은 그대로 둔다.
    if (cancelled.some(c => c.hour === hour)) window.closeReservationDetails && window.closeReservationDetails();
}

async function updateReservationDetails() {
    if (!S.selectedReservationContext || !S.currentUser) return;
    const context = S.selectedReservationContext;
    const { hour, room, key, week, day, booking } = context;
    if (week !== S.currentWeekId || day !== S.activeDay) return;
    const existing = S.reservations[key];
    if (!existing) { window.closeReservationDetails && window.closeReservationDetails(); return; }
    if (existing.isFixed) { showToast('고정 일정은 관리자 고정 일정 메뉴에서 수정해 주세요.', 'error'); return; }
    if (existing.locked || (existing.source && existing.source !== 'internal')) {
        showToast('외부 예약 플랫폼의 예약은 이곳에서 수정할 수 없어요.', 'error'); return;
    }
    const canEdit = isAdmin() || (S.currentUser.userType === 'staff' && S.currentUser.id === existing.userId) || (S.currentUser.allowedTeams || []).includes(existing.teamId);
    if (!canEdit) { showToast('수정 권한이 없습니다.', 'error'); return; }

    const teamSelect = document.getElementById('detail-team');
    const customTeam = document.getElementById('detail-team-custom');
    const userName = document.getElementById('detail-user-name');
    const note = document.getElementById('detail-note');
    const memo = document.getElementById('detail-memo');
    const adminMode = isAdmin() && !!teamSelect;
    const selectedTeam = adminMode ? (teamSelect?.value || 'external') : (existing.teamId || 'external');
    const matchedTeam = selectedTeam === 'external' ? null : getTeam(selectedTeam);
    const nextTeamName = adminMode
        ? (matchedTeam ? matchedTeam.name : (customTeam?.value || existing.teamName || '외부예약').trim().slice(0, 40))
        : existing.teamName;
    const colorHexRaw = adminMode ? (document.getElementById('detail-sheet-color-hex')?.value || '').trim() : (existing.sheetColor || '');
    const newSheetColor = isValidHexColor(colorHexRaw) ? colorHexRaw.toLowerCase() : '';

    const updates = {
        team_id: adminMode ? (matchedTeam ? matchedTeam.id : 'external') : existing.teamId,
        team_name: nextTeamName || '외부예약',
        user_name: adminMode ? ((userName?.value || '').trim().slice(0, 40) || '외부예약') : existing.userName,
        note: (note?.value || '').trim().slice(0, 120),
        memo: (memo?.value || '').trim().slice(0, 200),
        sheet_color: newSheetColor,
        sheet_owner: adminMode ? (newSheetColor ? (S.currentUser.displayName || S.currentUser.username || '') : '') : existing.sheetOwner,
        updated_by: S.currentUser.displayName || S.currentUser.username || '',
        updated_at: new Date().toISOString(),
    };

    // Editing just a memo must keep the composite team/department name,
    // long imported titles, original teacher and assigned colour intact.
    const teamChanged = adminMode && (selectedTeam !== (getTeam(booking.teamId)?.id || 'external')
        || (selectedTeam === 'external' && customTeam?.value !== booking.teamName));
    if (!teamChanged) {
        updates.team_id = existing.teamId;
        updates.team_name = existing.teamName;
    }
    if (!adminMode || userName.value === booking.userName) updates.user_name = existing.userName;
    if (updates.sheet_color === (existing.sheetColor || '').toLowerCase()) updates.sheet_owner = existing.sheetOwner;
    const changes = {note:updates.note, memo:updates.memo, updated_by:updates.updated_by, updated_at:updates.updated_at};
    if (teamChanged) {
        Object.assign(changes, {team_id: updates.team_id, team_name: updates.team_name});
        if (existing.lessonName === existing.teamName) changes.lesson_name = updates.team_name;
    }
    if (adminMode && updates.user_name !== existing.userName) Object.assign(changes,{user_name:updates.user_name, leader_name:updates.user_name});
    if (adminMode && updates.sheet_color !== (existing.sheetColor || '').toLowerCase())
        Object.assign(changes,{sheet_color:updates.sheet_color, sheet_owner:updates.sheet_owner});
    const save = document.getElementById('reservation-detail-save');
    save.disabled = true;
    try {
        let query = supabase.from('reservations').update(changes).eq('week_id',week).eq('day_id',day).eq('key',key);
        if (booking.id) query = query.eq('id',booking.id);
        query = booking.updatedAt ? query.eq('updated_at',booking.updatedAt) : query.is('updated_at',null);
        const {data:row,error} = await query.select('*').maybeSingle();
        if (error) throw error;
        if (!row) {showToast('다른 직원이 수정하거나 취소한 예약입니다. 상세를 다시 열어 주세요.', 'error');return;}
        if (S.currentWeekId !== week || S.activeDay !== day) return;
        S.rawReservations[key] = rowToReservation(row);
        context.booking = { ...S.rawReservations[key] };
        updateMergedReservationsAndRender();
        await addActivityLog('예약_수정', `${S.activeDay} ${hour} ${room}`, existing, updates);
        syncGoogleSheets('reserve', S.activeDay, hour, room, updates.team_name, updates.user_name, updates.note);
        dispatchKioskWebhook('reservation.updated', {
            room, startHour: hour, teamId: updates.team_id, teamName: updates.team_name,
            userName: updates.user_name, note: updates.note, memo: updates.memo,
        });
        for (const field of ['note','memo']) {
            if (updates[field] && existing[field] !== updates[field])
                await sendMentionNotifications(updates[field], {type:'memo', key, weekId:week, dayId:day});
        }
        notifyTeamLead(updates.team_id, '예약 수정', `${S.activeDay} ${hour} ${room}`);
        const logParts = [];
        if (existing.teamName !== updates.team_name) logParts.push(`활동단: ${existing.teamName} → ${updates.team_name}`);
        if (existing.userName !== updates.user_name) logParts.push(`담당자: ${existing.userName || '없음'} → ${updates.user_name || '없음'}`);
        if ((existing.note || '') !== (updates.note || '')) { const fromNote = existing.note ? `"${existing.note}"` : '없음'; const toNote = updates.note ? `"${updates.note}"` : '없음'; logParts.push(`예약사유: ${fromNote} → ${toNote}`); }
        if ((existing.memo || '') !== (updates.memo || '')) { const fromMemo = existing.memo ? `"${existing.memo}"` : '없음'; const toMemo = updates.memo ? `"${updates.memo}"` : '없음'; logParts.push(`메모: ${fromMemo} → ${toMemo}`); }
        if ((existing.sheetColor || '') !== (updates.sheet_color || '')) logParts.push(`시트색상: ${existing.sheetColor || '없음'} → ${updates.sheet_color || '없음'}`);
        if (logParts.length) await addComment(key, `[수정] ${logParts.join(' / ')}`, { isLog: true });
        showToast('세부 설정이 저장되었습니다.', 'success');
        if (S.selectedReservationContext === context) window.refreshDetailComments?.();
    } catch (e) { showToast('저장 실패: ' + koErr(e), 'error'); }
    finally { save.disabled = false; }
}

async function addComment(key, text, { isLog = false } = {}) {
    if (!text.trim() || !S.currentUser) return;
    const trimmed = text.trim().slice(0, 300);
    const match = { key, week_id: S.currentWeekId, day_id: S.activeDay };
    const row = await dbGet('reservations', match);
    if (!row || (!isLog && S.selectedReservationContext?.booking?.id && row.id !== S.selectedReservationContext.booking.id)) {
        if (isLog) return;
        throw Error('예약이 변경되었습니다. 상세를 다시 열어 주세요.');
    }
    const comments = [...(row.comments || [])];
    const comment = {
        text: trimmed,
        author: S.currentUser.displayName || S.currentUser.username,
        userId: S.currentUser.id,
        createdAt: new Date().toISOString(),
        ...(isLog ? { isLog: true } : {})
    };
    comments.push(comment);
    let append = supabase.from('reservations').update({comments}).eq('id',row.id);
    append = row.comments == null ? append.is('comments',null) : append.eq('comments',JSON.stringify(row.comments));
    const {data:written,error} = await append.select('id,updated_at').maybeSingle();
    if (error) throw error;
    if (!written) throw Error('다른 댓글이 추가되었습니다. 다시 시도해 주세요.');
    if (S.currentWeekId===match.week_id && S.activeDay===match.day_id && S.rawReservations[key]?.id===row.id) {
        S.rawReservations[key].comments = comments;
        S.rawReservations[key].updatedAt = written.updated_at;
        const context = S.selectedReservationContext;
        if (context?.booking?.id === row.id && context.booking.updatedAt === row.updated_at)
            context.booking.updatedAt = written.updated_at;
        window.dispatchEvent(new Event('schedule:rows'));
    }
    if (!isLog) await sendMentionNotifications(trimmed, { type: 'comment', key });
}

// ==================== TEAM LEADER NOTIFICATION ====================
async function notifyTeamLead(teamId, actionLabel, detail) {
    const team = getTeam(teamId);
    if (!team) return;
    const msg = `[유스나루 예약] ${actionLabel}\n활동단: ${team.name}\n${detail}\n담당자: ${S.currentUser?.displayName || ''}`;
    const allLeaderIds = team.leaderIds?.length ? team.leaderIds : (team.leaderId ? [team.leaderId] : []);
    const otherLeaderIds = allLeaderIds.filter(id => id !== S.currentUser?.id);
    for (const leaderId of otherLeaderIds) {
        dbInsert('notifications', {
            notif_type: 'reservation',
            to_user_id: leaderId,
            from_user_id: S.currentUser?.id || '',
            from_user_name: S.currentUser?.displayName || '',
            message: msg.slice(0, 200),
            is_read: false,
            data: { type: 'team_lead', teamId },
        }).catch(() => {});
    }
    window.sendOnesignalPush && sendOnesignalPush(otherLeaderIds, `[유스나루] ${actionLabel}`, `${team.name} · ${detail}`);
    if (team.slackWebhookUrl) {
        const params = new URLSearchParams();
        params.set('payload', JSON.stringify({ text: msg }));
        fetch(team.slackWebhookUrl, { method: 'POST', mode: 'no-cors', body: params }).catch(() => {});
    }
}

// ==================== RANGE RESERVATION ====================
async function showRangeReserveModal(preHour = null, preRoom = null) {
    if (S.currentUser?.userType === 'staff') return openStaffSchedule(preHour, preRoom);
    if (!S.currentUser) return;
    const data = await openBookingModal({ isRange: true, preHour, preRoom });
    if (!data) return;
    const { room, startH, endH, lessonName, userName, note, memo } = data;
    if (!S.selectedTeamId || !room) { showToast('활동단과 공간을 선택해주세요.', 'error'); return; }
    if (endH <= startH) { showToast('종료 시간은 시작 시간보다 늦어야 합니다.', 'error'); return; }
    const team = getTeam(S.selectedTeamId);
    if (!team) return;
    const hours = [];
    for (let h = startH; h < endH; h++) hours.push(`${String(h).padStart(2,'0')}:00`);
    // S.reservationApproval 이 켜져 있으면(관리자 제외) 신청 → reservation_requests 대기열.
    const isPendingFlow = S.reservationApproval && !isAdmin();
    const coTeamIds = data.coTeamIds || [];
    const pickedDept = data.department || '';
    const deptMode = pickedDept ? 'dept' : 'team';
    const department = (team.deptConfig?.enabled && pickedDept) ? pickedDept : '';
    const teamLabel = composeTeamName(team, coTeamIds, department, { reserveByDept: !!team.deptConfig?.reserveByDept, deptMode });
    const teamKey = composeTeamKey(team, coTeamIds, department, { reserveByDept: !!team.deptConfig?.reserveByDept, deptMode });
    // 하위부서 선택지에서 고른 값을 우선 사용한다. 빈 값이면 대표 활동단명으로 예약한다.
    const skipped = [];
    const bookedHours = [];
    const bookedLeader = getTeamLeaderName(team) || (userName || S.currentUser.displayName);
    for (const hour of hours) {
        const key = `${hour}-${room}`.replace(/\//g, '_');
        if (S.reservations[key]) { skipped.push(hour); continue; }
        const leaderName = getTeamLeaderName(team);
        const resData = { teamId: team.id, teamKey, teamName: teamLabel, coTeamIds, userName: leaderName || (userName || S.currentUser.displayName), leaderName: leaderName || '', applicantName: userName || S.currentUser.displayName, userId: S.currentUser.id, isFixed: false, lessonName, note, memo, status: isPendingFlow ? 'pending' : 'approved', department, deptMode, room, hour };
        if (isPendingFlow) {
            const dup = (S.requests[key] || []).find(r => r.teamId === team.id);
            if (dup) { skipped.push(hour); continue; }
            await dbInsert('reservation_requests', requestRowPayload(resData, S.currentWeekId, S.activeDay, key));
            await addActivityLog('예약_신청', `${S.activeDay} ${hour} ${room}`, null, resData);
        } else {
            const won = await claimSlot(resRowPayload(resData, S.currentWeekId, S.activeDay, key));
            if (!won) { skipped.push(hour); continue; }
            await addActivityLog('예약_등록', `${S.activeDay} ${hour} ${room}`, null, resData);
            bookedHours.push(hour);
        }
    }
    // 연속 시간대는 시트에 1개의 통합 블록(예: 12/15(화) / 내용 / 10~13시 / (담당자))으로 기록 (인접 기존 예약도 합쳐 세로 병합)
    if (!isPendingFlow && bookedHours.length > 0) {
        const sampleRes = { teamId: team.id, teamKey, teamName: teamLabel, isFixed: false, userName: bookedLeader, applicantName: userName || S.currentUser.displayName, source: 'internal' };
        bookedHours.sort((a, b) => HOURS.indexOf(a) - HOURS.indexOf(b));
        let segStart = bookedHours[0];
        let segPrevIdx = HOURS.indexOf(segStart);
        const flushSeg = (sHour, lastIdx) => {
            let sIdx = HOURS.indexOf(sHour);
            let eIdx = lastIdx;
            while (sIdx > 0) {
                const pk = `${HOURS[sIdx - 1]}-${room}`.replace(/\//g, '_');
                if (isSameBookingGroup(S.reservations[pk] || S.rawReservations[pk], sampleRes)) sIdx--;
                else break;
            }
            while (eIdx + 1 < HOURS.length) {
                const nk = `${HOURS[eIdx + 1]}-${room}`.replace(/\//g, '_');
                if (isSameBookingGroup(S.reservations[nk] || S.rawReservations[nk], sampleRes)) eIdx++;
                else break;
            }
            const eHour = HOURS[eIdx + 1] || '22:00';
            syncGoogleSheets('reserve', S.activeDay, HOURS[sIdx], room, lessonName || teamLabel, bookedLeader, note, {
                endHour: eHour,
                leaderName: bookedLeader,
            });
        };
        for (let i = 1; i < bookedHours.length; i++) {
            const curIdx = HOURS.indexOf(bookedHours[i]);
            if (curIdx === segPrevIdx + 1) {
                segPrevIdx = curIdx;
            } else {
                flushSeg(segStart, segPrevIdx);
                segStart = bookedHours[i];
                segPrevIdx = curIdx;
            }
        }
        flushSeg(segStart, segPrevIdx);
        dispatchKioskWebhook('reservation.created', {
            room, startHour: bookedHours[0], endHour: HOURS[HOURS.indexOf(bookedHours[bookedHours.length - 1]) + 1] || '22:00',
            hours: bookedHours, teamId: team.id, teamName: teamLabel, lessonName,
            applicantName: userName || S.currentUser.displayName, leaderName: bookedLeader, note, status: 'approved',
        });
    }
    if (isPendingFlow) {
        showToast(`${hours.length - skipped.length}개 시간대 예약 신청 완료! 담당자 승인 후 확정됩니다.`, 'success');
    } else {
        if (skipped.length > 0) showToast(`${hours.length - skipped.length}개 등록, ${skipped.length}개 건너뜀 (이미 예약됨)`, 'info');
        else showToast(`${hours.length}개 시간대 예약 완료.`, 'success');
        notifyTeamLead(team.id, '범위 예약', `${S.activeDay} ${hours[0]}~${HOURS[HOURS.indexOf(hours[hours.length-1])+1]||''} ${room}`);
    }
}
window.showRangeReserveModal = showRangeReserveModal;

// ==================== APPROVAL QUEUE (reservation_requests) ====================
function keyToHourRoom(key) {
    const parts = (key || '').split('-');
    return { hour: parts[0] || '', room: parts.slice(1).join('-').replace(/_/g, '/') };
}

// 요청자에게 승인/거절 결정 알림 (notifications + OneSignal)
function notifyRequestDecision(req, decision) {
    const label = decision === 'approved' ? '승인' : '거절';
    const { hour, room } = keyToHourRoom(req.key);
    const message = `[유스나루 예약] ${req.team_name} 신청이 ${label}되었습니다. (${req.day_id} ${hour} ${room})`;
    dbInsert('notifications', {
        notif_type: 'reservation',
        to_user_id: req.user_id,
        from_user_id: S.currentUser?.id || '',
        from_user_name: S.currentUser?.displayName || '관리자',
        message: message.slice(0, 200),
        is_read: false,
        data: { type: 'approval_decision', decision, key: req.key, weekId: req.week_id, dayId: req.day_id },
    }).catch(() => {});
    if (req.user_id) {
        window.sendOnesignalPush && sendOnesignalPush([req.user_id], '[유스나루] 예약 승인 결과', `${req.team_name} ${label}`);
    }
}

// 관리자가 대기열 요청 하나를 '승인' → reservations 확정 1행 + 같은 슬롯의 나머지 pending 은 자동 거절.
// 슬롯당 1팀만 확정되도록 강제하고, 모든 결정(승인 1건 + 거절 N건)을 로그와 알림으로 남긴다.
async function approveRequest(requestId) {
    const req = await dbGet('reservation_requests', { id: requestId });
    if (!req) { showToast('요청을 찾을 수 없습니다.', 'error'); return; }
    if (req.status !== 'pending') { showToast('이미 처리된 요청입니다.', 'error'); return; }
    const adminName = S.currentUser?.displayName || '관리자';
    const { hour, room } = keyToHourRoom(req.key);

    const resData = {
        teamId: req.team_id, teamName: req.team_name, userId: req.user_id, userName: req.user_name,
        coTeamIds: req.co_team_ids || [], lessonName: req.lesson_name || '', note: req.note || '',
        memo: req.memo || '', department: req.department || '', status: 'approved', approvedBy: adminName,
    };
    if (!await claimSlot(resRowPayload(resData, req.week_id, req.day_id, req.key))) {
        showToast('이미 확정된 예약이 있습니다. 대기 신청을 유지합니다.', 'error');
        return;
    }

    // 이 요청 → approved
    await dbUpdate('reservation_requests', { id: requestId }, { status: 'approved', decided_by: adminName, decided_at: new Date().toISOString() });
    // 같은 슬롯의 다른 pending → rejected (슬롯당 1팀 보장)
    const siblings = await dbGetMany('reservation_requests', { key: req.key, week_id: req.week_id, day_id: req.day_id });
    const others = (siblings || []).filter(r => r.id !== requestId && r.status === 'pending');
    for (const other of others) {
        await dbUpdate('reservation_requests', { id: other.id }, { status: 'rejected', decided_by: adminName, decided_at: new Date().toISOString() });
    }

    // 로그: 승인 1건 + 거절 N건 전부 기록
    await addActivityLog('예약_승인', `${req.day_id} ${hour} ${room}`, req, { status: 'approved', teamName: req.team_name });
    for (const other of others) {
        await addActivityLog('예약_거절', `${other.day_id} ${other.key}`, other, { status: 'rejected', teamName: other.team_name });
    }
    await addComment(req.key, `[예약 승인] ${req.team_name}`, { isLog: true });

    notifyRequestDecision(req, 'approved');
    for (const other of others) notifyRequestDecision(other, 'rejected');

    showToast(`${req.team_name} 승인 완료${others.length ? ` · ${others.length}건 자동 거절` : ''}`, 'success');
}

async function rejectRequest(requestId) {
    const req = await dbGet('reservation_requests', { id: requestId });
    if (!req) { showToast('요청을 찾을 수 없습니다.', 'error'); return; }
    if (req.status !== 'pending') { showToast('이미 처리된 요청입니다.', 'error'); return; }
    const adminName = S.currentUser?.displayName || '관리자';
    await dbUpdate('reservation_requests', { id: requestId }, { status: 'rejected', decided_by: adminName, decided_at: new Date().toISOString() });
    await addActivityLog('예약_거절', `${req.day_id} ${req.key}`, req, { status: 'rejected', teamName: req.team_name });
    notifyRequestDecision(req, 'rejected');
    showToast(`${req.team_name} 거절 완료`, 'success');
}

// 일반 사용자가 본인 신청을 취소
async function cancelRequest(requestId) {
    const req = await dbGet('reservation_requests', { id: requestId });
    if (!req) { showToast('요청을 찾을 수 없습니다.', 'error'); return; }
    await dbUpdate('reservation_requests', { id: requestId }, { status: 'cancelled' });
    await addActivityLog('예약_신청취소', `${req.day_id} ${req.key}`, req, { status: 'cancelled' });
    showToast('신청을 취소했습니다.', 'info');
}

export { openBookingModal, makeReservation, openCancelReservationModal, cancelReservation, updateReservationDetails, addComment, notifyTeamLead, showRangeReserveModal, approveRequest, rejectRequest, cancelRequest, notifyRequestDecision };
