import { supabase, dbUpsert, dbDelete } from './supabase.js';
import S from './state.js';
import { esc } from './utils.js';

// ==================== PRESENCE (접속자 수 · 다중 접속 & IP 표시) ====================
// 탭/기기(페이지 로드)마다 고유 세션 ID 발급:
// 1) 새로고침 시 이전 페이지의 beforeunload/pagehide 삭제가 새 페이지 세션을 지우는 0명 버그 원천 차단
// 2) 같은 아이디로 여러 기기/탭에서 접속해도 중복 세션이 모두 각각 표시됨
let _sessionId = null;
let _unloadBound = false;
let _visBound = false;

function getOrCreateSessionId(userId) {
    if (_sessionId && _sessionId.startsWith(`${userId}__`)) return _sessionId;
    const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    _sessionId = `${userId}__${rand}`;
    return _sessionId;
}

function deleteSessionKeepalive(sid) {
    if (!sid) return;
    try {
        const url = `${window.ENV.SUPABASE_URL}/rest/v1/active_sessions?id=eq.${encodeURIComponent(sid)}`;
        fetch(url, {
            method: 'DELETE',
            keepalive: true,
            headers: {
                apikey: window.ENV.SUPABASE_ANON_KEY,
                Authorization: `Bearer ${window.ENV.SUPABASE_ANON_KEY}`,
            },
        }).catch(() => {});
    } catch {}
}

async function writeCurrentPresence() {
    if (!S.currentUser) return;
    const sid = getOrCreateSessionId(S.currentUser.id);
    const ip = (S.clientIP && S.clientIP !== '알 수 없음') ? S.clientIP : (S.clientIP || '');
    await dbUpsert('active_sessions', {
        id: sid,
        user_id: S.currentUser.id,
        user_name: S.currentUser.username,
        display_name: S.currentUser.displayName,
        role: S.currentUser.role,
        photo_url: S.currentUser.photoUrl || null,
        ip,
        last_seen: new Date().toISOString(),
        week_id: S.currentWeekId,
    }, 'id').catch(() => {});
}

async function setupPresence() {
    if (!S.currentUser) return;
    if (S.presenceInterval) { clearInterval(S.presenceInterval); S.presenceInterval = null; }
    getOrCreateSessionId(S.currentUser.id);
    await writeCurrentPresence();
    S.presenceInterval = setInterval(writeCurrentPresence, 25000);

    if (!_visBound) {
        _visBound = true;
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && S.currentUser) writeCurrentPresence();
        });
    }
    if (!_unloadBound) {
        _unloadBound = true;
        const onLeave = () => { if (_sessionId) deleteSessionKeepalive(_sessionId); };
        window.addEventListener('pagehide', onLeave);
        window.addEventListener('beforeunload', onLeave);
    }
}

async function clearPresence() {
    if (S.presenceInterval) { clearInterval(S.presenceInterval); S.presenceInterval = null; }
    const sid = _sessionId;
    _sessionId = null;
    if (sid) {
        try { await dbDelete('active_sessions', { id: sid }); } catch {}
    }
}

function subscribePresence() {
    if (S.unsubPresence) { S.unsubPresence(); S.unsubPresence = null; }
    let interval;

    async function fetchPresence() {
        try {
            const threshold = new Date(Date.now() - 90 * 1000).toISOString();
            const { data } = await supabase.from('active_sessions')
                .select('*')
                .gt('last_seen', threshold);

            const list = (data || []).map(r => ({
                id: r.id,
                userId: r.user_id || String(r.id || '').split('__')[0],
                username: r.user_name,
                displayName: r.display_name,
                role: r.role,
                photoUrl: r.photo_url,
                ip: r.ip || '',
                lastSeen: new Date(r.last_seen).getTime(),
            }));

            // 로그인 중인데 DB 반영 직전이라면 현재 세션을 즉시 포함해 0명으로 뜨는 현상 방지
            if (S.currentUser && _sessionId && !list.some(u => u.id === _sessionId)) {
                list.push({
                    id: _sessionId,
                    userId: S.currentUser.id,
                    username: S.currentUser.username,
                    displayName: S.currentUser.displayName,
                    role: S.currentUser.role,
                    photoUrl: S.currentUser.photoUrl || null,
                    ip: S.clientIP || '',
                    lastSeen: Date.now(),
                });
            }

            list.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
            S.onlineUsers = list;
            S.onlineCount = list.length;
            renderOnlineCount();
            // 팝업이 열려 있으면 실시간 갱신
            const openPopup = document.getElementById('online-users-popup');
            if (openPopup) renderOnlinePopupContent(openPopup);
        } catch {}
    }

    const channel = supabase.channel('active-sessions-rt')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'active_sessions' }, fetchPresence)
        .subscribe();

    fetchPresence();
    interval = setInterval(fetchPresence, 20000);
    S.unsubPresence = () => {
        clearInterval(interval);
        supabase.removeChannel(channel);
    };

    // IP 조회 완료 시 즉시 하트비트 + 목록 갱신
    window.refreshPresenceNow = async () => {
        if (!S.currentUser) return;
        await writeCurrentPresence();
        await fetchPresence();
    };
}

function renderOnlineCount() {
    const el = document.getElementById('online-count-badge');
    if (!el) return;
    el.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse inline-block"></span>${S.onlineCount}명 접속 중`;
    el.classList.toggle('hidden', S.onlineCount === 0);
    if (S.onlineCount > 0) el.classList.add('inline-flex');
    if (!el._onlineClickBound) {
        el._onlineClickBound = true;
        el.style.cursor = 'pointer';
        el.addEventListener('click', e => {
            e.stopPropagation();
            toggleOnlineUsersPopup(el);
        });
    }
}
window.renderOnlineCount = renderOnlineCount;

function renderOnlinePopupContent(popup) {
    const roleLabel = r => ({ superadmin: '관리자', admin: '관리자', user: '일반' }[r] || '');
    const roleColor = r => ({ superadmin: 'text-amber-600', admin: 'text-amber-600', user: 'text-slate-400' }[r] || 'text-slate-400');

    // 동일 아이디 중복 접속 횟수 계산 (표시용)
    const userCounts = {};
    S.onlineUsers.forEach(u => {
        const key = u.userId || u.username || u.id;
        userCounts[key] = (userCounts[key] || 0) + 1;
    });

    popup.innerHTML = `
        <div class="px-4 pb-2 border-b border-slate-100 mb-2">
            <div class="flex items-center justify-between gap-1.5">
                <div class="flex items-center gap-1.5">
                    <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block"></span>
                    <span class="text-xs font-bold text-slate-700">현재 접속 중 (${S.onlineCount}명)</span>
                </div>
                <span class="text-[10px] text-slate-400">중복 접속 포함</span>
            </div>
        </div>
        <div class="px-2 space-y-0.5 max-h-72 overflow-y-auto">
            ${S.onlineUsers.map(u => {
                const name = esc(u.displayName || u.username || '사용자');
                const initial = name ? name[0] : '?';
                const isMe = _sessionId ? (u.id === _sessionId) : (S.currentUser && u.userId === S.currentUser.id);
                const dupCount = userCounts[u.userId || u.username || u.id] || 1;
                const ipText = u.ip || (isMe && S.clientIP) || '확인 중...';
                return `<div class="flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-slate-50 transition-colors">
                    ${u.photoUrl
                        ? `<img src="${esc(u.photoUrl)}" class="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-200">`
                        : `<span class="w-8 h-8 rounded-full ${u.role === 'admin' || u.role === 'superadmin' ? 'bg-amber-100 text-amber-700' : 'bg-teal-100 text-teal-700'} text-sm font-bold flex items-center justify-center shrink-0">${initial}</span>`
                    }
                    <div class="min-w-0 flex-1">
                        <p class="text-sm font-semibold text-slate-800 leading-tight truncate">${name}${isMe ? ' <span class="text-[10px] text-teal-600 font-semibold">(현재 기기)</span>' : ''}${dupCount > 1 && !isMe ? ' <span class="text-[10px] text-indigo-500 font-normal">(다중)</span>' : ''}</p>
                        <p class="text-[11px] ${roleColor(u.role)} leading-tight">@${esc(u.username || '')} · ${roleLabel(u.role)}</p>
                        <p class="text-[10px] text-slate-400 font-mono leading-tight mt-0.5 truncate">IP: ${esc(ipText)}</p>
                    </div>
                    <span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span>
                </div>`;
            }).join('')}
        </div>`;
}

function toggleOnlineUsersPopup(anchor) {
    let popup = document.getElementById('online-users-popup');
    if (popup) { popup.remove(); return; }

    popup = document.createElement('div');
    popup.id = 'online-users-popup';
    popup.className = 'fixed z-[9999] bg-white rounded-2xl shadow-2xl border border-slate-200 py-3 min-w-[250px] max-w-[320px]';
    renderOnlinePopupContent(popup);

    document.body.appendChild(popup);

    const rect = anchor.getBoundingClientRect();
    const popW = 280;
    let left = rect.left;
    if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
    if (left < 8) left = 8;
    popup.style.top = (rect.bottom + 6) + 'px';
    popup.style.left = left + 'px';
    popup.style.width = popW + 'px';

    const close = e => { if (!popup.contains(e.target) && !anchor.contains(e.target)) { popup.remove(); document.removeEventListener('click', close); } };
    setTimeout(() => document.addEventListener('click', close), 0);
}

export { setupPresence, clearPresence, subscribePresence, renderOnlineCount, toggleOnlineUsersPopup };
