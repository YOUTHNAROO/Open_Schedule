import { supabase } from './supabase.js';
import S from './state.js';
import { showToast } from './ui.js';

// ==================== 교실 즐겨찾기 ====================
// 저장 위치: app_users.data.favoriteRooms (string[])
// 스키마 변경 없이 기존 data JSONB 에 키를 추가한다. (securityQuestion/photoUrl 과 동일 방식)

function getFavorites() {
    return S.favoriteRooms || [];
}

function isFavorite(room) {
    return (S.favoriteRooms || []).includes(room);
}

// 로그인/세션복원 시 app_users 행에서 즐겨찾기를 메모리로 주입.
function loadFavorites(userRow) {
    S.favoriteRooms = (userRow && userRow.data && Array.isArray(userRow.data.favoriteRooms))
        ? [...userRow.data.favoriteRooms]
        : [];
}

// 낙관적 갱신 → 저장 → 실패 시 롤백.
// data 는 반드시 읽어서 병합한다(다른 키를 덮어쓰면 보안질문/암호복구가 날아간다).
async function toggleFavorite(room) {
    if (!S.currentUser) { showToast('로그인이 필요합니다.', 'error'); return; }
    const before = [...(S.favoriteRooms || [])];
    const next = before.includes(room) ? before.filter(r => r !== room) : [...before, room];
    S.favoriteRooms = next;
    rerenderFavoriteViews();

    try {
        const { data: rows, error: selErr } = await supabase
            .from('app_users').select('data').eq('id', S.currentUser.id);
        if (selErr) throw selErr;
        const cur = (rows && rows[0] && rows[0].data) || {};
        const { error } = await supabase
            .from('app_users')
            .update({ data: { ...cur, favoriteRooms: next } })
            .eq('id', S.currentUser.id);
        if (error) throw error;
    } catch (e) {
        S.favoriteRooms = before;
        rerenderFavoriteViews();
        showToast('즐겨찾기 저장에 실패했습니다.', 'error');
    }
}

// 즐겨찾기가 바뀌면 영향받는 화면을 모두 갱신한다.
function rerenderFavoriteViews() {
    window.renderRoomFilterTabs && window.renderRoomFilterTabs();
    window.renderTable && window.renderTable();
    window.renderSimpleStep1 && window.renderSimpleStep1();
}

window.toggleFavoriteRoom = (room) => toggleFavorite(room);

export { getFavorites, isFavorite, loadFavorites, toggleFavorite, rerenderFavoriteViews };
