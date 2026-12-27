import S from './state.js';
import { FLOORS, DAYS, HOURS, EMPTY_SLOT_TEXT } from './constants.js';
import { esc, getTeam, isAdmin, getWeekDateRange, getWeekId, formatWeekLabel } from './utils.js';
import { showToast } from './ui.js';
import { getRoomBlock, getWebmakerBlock } from './data.js';
import { isFavorite, toggleFavorite } from './favorites.js';
import { makeReservation, showRangeReserveModal } from './reservations.js';
import { getReservationCardStyle, showBookingTypeModal } from './render.js';
import { updateMobileBottomBar } from './mobile.js';

const MOBILE_BP = 1024;

function isMobileViewport() {
    return window.innerWidth < MOBILE_BP;
}

// 교실 한 칸 렌더. 즐겨찾기 상단 고정 섹션과 전체(층별) 목록에서 함께 쓴다.
function simpleRoomItem(room) {
    const fav = isFavorite(room);
    const star = S.currentUser
        ? `<button type="button" class="simple-fav-btn shrink-0 w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${fav ? 'text-amber-400' : 'text-slate-300'}" data-room="${esc(room)}" aria-label="즐겨찾기">${fav ? '★' : '☆'}</button>`
        : '';
    return `<button type="button" class="simple-room-btn w-full flex items-center gap-2 px-3 py-3 rounded-xl border border-slate-200 bg-white hover:border-teal-300 hover:bg-teal-50/50 transition-all text-left" data-room="${esc(room)}">
        <span class="flex-1 text-sm font-bold text-slate-800">${esc(room)}</span>
        ${star}
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-300 shrink-0"></i>
    </button>`;
}

// 단계 전환 시 스크롤을 맨 위로 되돌린다.
// 모바일은 body가 실제 스크롤러이므로(index.html: lg:h-screen lg:overflow-hidden),
// 요일 목록을 아래까지 스크롤한 뒤 다음 단계로 넘어가면 시간 목록이 하단(21시 근처)부터
// 보이는 문제가 있었다. 단계 컨테이너와 창 스크롤을 함께 초기화해야 09:00부터 뜬다.
function resetSimpleScroll() {
    const panel = document.getElementById('simple-mode-panel');
    ['simple-step-1', 'simple-step-2', 'simple-step-3'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.scrollTop = 0;
    });
    if (panel) panel.scrollTop = 0;
    // 렌더 직후 레이아웃이 확정되기 전에 스크롤하면 되돌아가는 경우가 있어 다음 프레임에도 한 번 더.
    const toTop = () => window.scrollTo({ top: 0, behavior: 'auto' });
    toTop();
    requestAnimationFrame(toTop);
}

function goSimpleStep(step) {
    S.simpleStep = step;
    if (step === 1) S.simpleRoom = null;
    renderSimpleCurrentStep();
    resetSimpleScroll();
}

function renderSimpleBreadcrumb() {
    const el = document.getElementById('simple-breadcrumb');
    if (!el) return;
    const day = DAYS.find(d => d.id === S.activeDay);
    const parts = [];
    if (S.simpleStep >= 1) parts.push('교실');
    if (S.simpleStep >= 2 && S.simpleRoom) parts.push(esc(S.simpleRoom));
    if (S.simpleStep >= 3 && day) parts.push(day.fullLabel);
    if (S.simpleStep >= 4) parts.push('예약 입력');
    el.innerHTML = parts.map((p, i) =>
        `<span class="${i === parts.length - 1 ? 'text-teal-700 font-bold' : ''}">${p}</span>`
    ).join('<span class="text-slate-300 mx-1">›</span>');
}

function renderSimpleCurrentStep() {
    renderSimpleBreadcrumb();
    const backBtn = document.getElementById('simple-back-btn');
    if (backBtn) backBtn.classList.toggle('hidden', S.simpleStep <= 1);

    const s1 = document.getElementById('simple-step-1');
    const s2 = document.getElementById('simple-step-2');
    const s3 = document.getElementById('simple-step-3');
    s1?.classList.toggle('hidden', S.simpleStep !== 1);
    s2?.classList.toggle('hidden', S.simpleStep !== 2);
    s3?.classList.toggle('hidden', S.simpleStep !== 3);

    if (S.simpleStep === 1) renderSimpleStep1();
    else if (S.simpleStep === 2) renderSimpleStep2();
    else if (S.simpleStep === 3) renderSimpleStep3();
    lucide.createIcons();
}

function renderSimpleStep1() {
    const c = document.getElementById('simple-room-list');
    if (!c) return;
    const favRooms = S.favoriteRooms || [];

    // 1) 즐겨찾기 교실은 별도 탭이 아니라 목록 최상단에 우선 배치한다.
    const favSection = favRooms.length
        ? `<div class="mb-3">
            <p class="text-[10px] font-bold text-amber-500 uppercase tracking-wider px-1 mb-1.5">★ 즐겨찾기</p>
            <div class="flex flex-col gap-1.5">${favRooms.map(simpleRoomItem).join('')}</div>
        </div>`
        : '';

    // 2) 전체 교실(층별 그룹) — 즐겨찾기 여부와 무관하게 항상 전체를 보여준다.
    const allSection = FLOORS.map(floor => `
        <div class="mb-3">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1 mb-1.5">${esc(floor.label)}</p>
            <div class="flex flex-col gap-1.5">${floor.rooms.map(simpleRoomItem).join('')}</div>
        </div>`).join('');

    c.innerHTML = favSection + allSection;

    c.querySelectorAll('.simple-room-btn').forEach(btn => {
        btn.addEventListener('click', e => {
            if (e.target.closest('.simple-fav-btn')) return;
            S.simpleRoom = btn.dataset.room;
            goSimpleStep(2);
        });
    });
    c.querySelectorAll('.simple-fav-btn').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            toggleFavorite(btn.dataset.room);
        });
    });
}

function shiftSimpleWeek(delta) {
    const { start } = getWeekDateRange(S.currentWeekId);
    const target = new Date(start);
    target.setDate(start.getDate() + delta * 7);
    const newWeekId = getWeekId(target);
    // 데스크톱과 동일한 주차 이동 로직(sidebar.js)을 재사용: 구독 재설정 + 요일 탭 갱신.
    if (window.navigateToWeek) window.navigateToWeek(newWeekId);
    else { S.currentWeekId = newWeekId; window.subscribeToReservations && window.subscribeToReservations(); }
    renderSimpleStep2();
    resetSimpleScroll();
}

function renderSimpleStep2() {
    const c = document.getElementById('simple-day-list');
    if (!c) return;
    const nav = document.getElementById('simple-week-nav');
    if (nav) {
        nav.innerHTML = `
            <button type="button" id="simple-week-prev" class="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors" aria-label="이전 주"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
            <div class="flex-1 text-center min-w-0">
                <span class="text-sm font-bold text-slate-800">${esc(formatWeekLabel(S.currentWeekId))}</span>
            </div>
            <button type="button" id="simple-week-next" class="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors" aria-label="다음 주"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>`;
        nav.querySelector('#simple-week-prev')?.addEventListener('click', () => shiftSimpleWeek(-1));
        nav.querySelector('#simple-week-next')?.addEventListener('click', () => shiftSimpleWeek(+1));
    }
    const { start } = getWeekDateRange(S.currentWeekId);
    const today = new Date(); today.setHours(0, 0, 0, 0);

    c.innerHTML = DAYS.map((day, idx) => {
        const dayDate = new Date(start);
        dayDate.setDate(start.getDate() + idx);
        const dateStr = `${dayDate.getMonth() + 1}/${dayDate.getDate()}`;
        const isToday = dayDate.getTime() === today.getTime();
        const isActive = day.id === S.activeDay;
        return `<button type="button" class="simple-day-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl border transition-all text-left ${isActive ? 'border-teal-400 bg-teal-50' : 'border-slate-200 bg-white hover:border-teal-200 hover:bg-teal-50/30'}" data-day="${day.id}">
            <div class="w-10 h-10 rounded-xl flex flex-col items-center justify-center shrink-0 ${isToday ? 'bg-teal-500 text-white' : 'bg-slate-100 text-slate-600'}">
                <span class="text-[9px] font-semibold leading-none">${dateStr}</span>
                <span class="text-xs font-black leading-tight">${day.label}</span>
            </div>
            <div class="flex-1 min-w-0">
                <p class="text-sm font-bold text-slate-800">${day.fullLabel}</p>
                ${isToday ? '<p class="text-[10px] text-teal-600 font-semibold">오늘</p>' : ''}
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-slate-300 shrink-0"></i>
        </button>`;
    }).join('');

    c.querySelectorAll('.simple-day-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            S.activeDay = btn.dataset.day;
            window.renderDayTabs && window.renderDayTabs();
            window.subscribeToReservations && window.subscribeToReservations();
            goSimpleStep(3);
        });
    });
}

function canBookSimpleSlot(hour, room) {
    if (!S.currentUser) return false;
    if (!S.selectedTeamId && S.currentUser?.userType !== 'staff') return false;
    const wmBlock = getWebmakerBlock(hour, room);
    if (wmBlock && !isAdmin()) return false;
    const block = getRoomBlock(hour, room);
    if (block && !isAdmin()) {
        const isCustomBlock = block.allowedTeamId === '__custom__';
        const allowed = isCustomBlock
            ? (block.allowedUserIds || []).includes(S.currentUser.id)
            : ((S.currentUser.allowedTeams || []).includes(block.allowedTeamId) && S.selectedTeamId === block.allowedTeamId);
        if (!allowed) return false;
    }
    return true;
}

function renderSimpleStep3() {
    const c = document.getElementById('simple-time-list');
    const title = document.getElementById('simple-time-title');
    if (!c || !S.simpleRoom) return;

    const day = DAYS.find(d => d.id === S.activeDay);
    if (title) title.textContent = `${S.simpleRoom} · ${day?.fullLabel || S.activeDay}`;

    // 범위 예약은 시간 슬롯을 눌렀을 때 뜨는 방식 선택 팝업에서 고르는 것이 기본 동선이다(PC와 동일).
    // 상단 버튼은 "빈 시간이 없을 때"도 범위 예약을 열 수 있는 보조 진입점으로 남겨둔다.
    const rangeBtn = document.getElementById('simple-range-btn');
    if (rangeBtn) {
        rangeBtn.onclick = async () => {
            if (!S.currentUser) { showToast('로그인이 필요합니다.', 'error'); return; }
            if (!S.selectedTeamId && S.currentUser?.userType !== 'staff') { showToast('활동단을 먼저 선택하세요.', 'error'); return; }
            showRangeReserveModal(null, S.simpleRoom);
        };
    }

    if (!S.currentUser) {
        c.innerHTML = `<div class="text-center py-10 text-slate-400 text-sm">로그인 후 예약할 수 있습니다.</div>`;
        return;
    }
    if (!S.selectedTeamId && S.currentUser?.userType !== 'staff') {
        c.innerHTML = `<div class="text-center py-10 text-slate-400">
            <p class="text-sm font-bold text-slate-500 mb-2">활동단을 먼저 선택하세요</p>
            <button type="button" id="simple-pick-team" class="text-xs font-bold text-teal-600 bg-teal-50 border border-teal-200 px-3 py-1.5 rounded-lg">활동단 선택</button>
        </div>`;
        document.getElementById('simple-pick-team')?.addEventListener('click', () => window.openMobileDrawer?.('teams'));
        return;
    }

    c.innerHTML = HOURS.map(hour => {
        const key = `${hour}-${S.simpleRoom}`.replace(/\//g, '_');
        const res = S.reservations[key];
        const wmBlock = getWebmakerBlock(hour, S.simpleRoom);
        const block = getRoomBlock(hour, S.simpleRoom);
        const canBook = !res && canBookSimpleSlot(hour, S.simpleRoom);

        if (!res && wmBlock) {
            return `<div class="w-full text-left px-3 py-2.5 rounded-xl border-2 border-rose-200 bg-rose-50/80 opacity-85">
                <div class="flex items-center justify-between"><span class="text-sm font-bold text-rose-700">${hour}</span><span class="text-[9px] font-bold text-rose-600">🚫 ${wmBlock.type === 'holiday' ? '휴일' : '휴일시간'}</span></div>
                <p class="text-[11px] font-semibold text-rose-600 mt-0.5">${esc(wmBlock.content || '홈페이지 차단')}</p>
            </div>`;
        }

        if (res) {
            const team = getTeam(res.teamId);
            const card = getReservationCardStyle(res, team);
            const coBadge = res.coTeamIds?.length ? `<span class="text-[9px] font-bold text-violet-600 bg-violet-50 border border-violet-200 px-1.5 py-0.5 rounded-full">🤝 연합</span>` : '';
            const pending = res.status === 'pending';
            const roomEsc = esc(S.simpleRoom).replace(/'/g, "\\'");
            return `<button type="button" class="simple-time-res w-full text-left px-3 py-2.5 rounded-xl border-2 transition-all" style="${card.style}" onclick="openReservationDetails('${hour}','${roomEsc}')">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-black text-slate-700">${hour}</span>
                    <div class="flex items-center gap-1">${coBadge}${pending ? '<span class="text-[9px] font-bold text-orange-600">대기</span>' : ''}${res.isFixed ? '<span class="text-[9px]">🔒</span>' : ''}</div>
                </div>
                <p class="text-xs font-bold mt-1 leading-tight">${esc(res.lessonName || res.teamName)}</p>
                ${res.userName ? `<p class="text-[10px] opacity-70 mt-0.5">${esc(res.userName)}</p>` : ''}
            </button>`;
        }

        const queue = S.requests[key] || [];
        if (queue.length) {
            const roomEsc = esc(S.simpleRoom).replace(/'/g, "\\'");
            return `<button type="button" class="simple-time-queue w-full text-left px-3 py-2.5 rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/80 transition-all" onclick="openRequestQueueDetails('${hour}','${roomEsc}')">
                <div class="flex items-center justify-between"><span class="text-sm font-bold text-orange-700">${hour}</span><span class="text-[9px] font-bold text-orange-500">승인 대기 ${queue.length}명</span></div>
                <p class="text-[11px] font-semibold text-orange-700 mt-0.5">${esc(queue.slice(0, 2).map(r => r.teamName).join(' · '))}</p>
            </button>`;
        }

        if (block && !canBook) {
            const who = block.allowedTeamId === '__custom__' ? '지정 사용자 전용' : `${getTeam(block.allowedTeamId)?.name || '특정 활동단'} 전용`;
            return `<div class="w-full px-3 py-2.5 rounded-xl border border-purple-200 bg-purple-50/80 opacity-80">
                <div class="flex items-center justify-between"><span class="text-sm font-bold text-purple-800">${hour}</span><span class="text-[9px] text-purple-600 font-semibold">전용</span></div>
                <p class="text-[10px] text-purple-600 mt-0.5">${esc(who)}</p>
            </div>`;
        }

        return `<button type="button" class="simple-time-free w-full flex items-center justify-between px-3 py-3 rounded-xl border-2 border-dashed border-slate-200 hover:border-teal-400 hover:bg-teal-50 transition-all" data-hour="${hour}">
            <span class="text-sm font-bold text-slate-700">${hour}</span>
            <span class="text-[10px] font-bold" style="color:${EMPTY_SLOT_TEXT}">예약하기</span>
        </button>`;
    }).join('');

    c.querySelectorAll('.simple-time-free').forEach(btn => {
        btn.addEventListener('click', async () => {
            const hour = btn.dataset.hour;
            const room = S.simpleRoom;
            if (!canBookSimpleSlot(hour, room)) {
                showToast('이 시간대는 예약할 수 없습니다.', 'error');
                return;
            }
            // PC(시간표 빈 칸 클릭)와 동일하게 '단일 예약 / 범위 예약' 선택 팝업을 먼저 띄운다.
            const type = await showBookingTypeModal(hour, room);
            if (type === 'single') await makeReservation(hour, room);
            else if (type === 'range') await showRangeReserveModal(hour, room);
            else return;
            renderSimpleStep3();
        });
    });
}

function applySimpleModeUI() {
    const mobile = isMobileViewport();
    const gridPanel = document.getElementById('schedule-grid-panel');
    const simplePanel = document.getElementById('simple-mode-panel');
    const toggleBtn = document.getElementById('btn-simple-mode-toggle');
    const dayTabsRow = document.getElementById('schedule-toolbar');

    if (!S.currentUser) {
        S.simpleMode = false;
        S.simpleModeExplicit = false;
    } else if (mobile && !S.simpleModeExplicit && S.simpleMode === false && S.simpleStep === 1 && !S.simpleRoom) {
        // 모바일 최초 진입 시에만 자동으로 간편모드로 들어간다.
        // 사용자가 명시적으로 전체보기/간편모드 토글을 눌렀다면(simpleModeExplicit) 강제하지 않는다.
        S.simpleMode = true;
    }

    const showSimple = mobile && S.simpleMode && !!S.currentUser;

    gridPanel?.classList.toggle('hidden', showSimple);
    simplePanel?.classList.toggle('hidden', !showSimple);
    dayTabsRow?.classList.toggle('hidden', showSimple);

    if (toggleBtn) {
        toggleBtn.classList.toggle('hidden', !mobile || !S.currentUser);
        const label = toggleBtn.querySelector('span');
        if (label) label.textContent = showSimple ? '전체보기' : '간편모드';
    }

    if (showSimple) {
        renderSimpleCurrentStep();
    }

    updateMobileBottomBar();
    lucide.createIcons();
}

function setupSimpleMode() {
    document.getElementById('btn-simple-mode-toggle')?.addEventListener('click', () => {
        if (!isMobileViewport()) return;
        S.simpleModeExplicit = true;
        S.simpleMode = !S.simpleMode;
        if (S.simpleMode) {
            S.simpleStep = 1;
            S.simpleRoom = null;
        }
        applySimpleModeUI();
        resetSimpleScroll();
        if (!S.simpleMode) {
            window.renderTable && window.renderTable();
            window.renderRoomFilterTabs && window.renderRoomFilterTabs();
        }
    });

    document.getElementById('simple-back-btn')?.addEventListener('click', () => {
        if (S.simpleStep > 1) goSimpleStep(S.simpleStep - 1);
    });

    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (!isMobileViewport()) S.simpleMode = false;
            applySimpleModeUI();
        }, 120);
    });
}

function resetSimpleModeOnLogout() {
    S.simpleMode = false;
    S.simpleStep = 1;
    S.simpleRoom = null;
    S.simpleModeExplicit = false;
}

window.renderSimpleStep1 = renderSimpleStep1;
window.renderSimpleStep2 = renderSimpleStep2;
window.renderSimpleStep3 = renderSimpleStep3;
window.applySimpleModeUI = applySimpleModeUI;

export {
    isMobileViewport,
    setupSimpleMode,
    applySimpleModeUI,
    renderSimpleStep1,
    renderSimpleStep2,
    renderSimpleStep3,
    resetSimpleModeOnLogout,
    goSimpleStep,
};
