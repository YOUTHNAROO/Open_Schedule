import { auth } from './firebase.js';
import S from './state.js';
import { getActiveDateISO } from './data.js';

// ==================== KIOSK WEBHOOK DISPATCH ====================
// 웹/앱에서 예약 생성·수정·승인·취소 시 Supabase Edge Function(kiosk-api)을 통해
// 등록된 키오스크 웹훅 엔드포인트에 서명된 이벤트를 비동기(non-blocking) 발송한다.

async function dispatchKioskWebhook(event, data = {}) {
    try {
        const baseUrl = window.ENV?.SUPABASE_URL;
        if (!baseUrl) return;
        const user = auth?.currentUser;
        if (!user) return;
        const idToken = await user.getIdToken();
        if (!idToken) return;

        const payload = {
            event,
            data: {
                source: 'internal',
                date: data.date || getActiveDateISO(),
                weekId: data.weekId || S.currentWeekId || '',
                dayId: data.dayId || S.activeDay || '',
                actorName: S.currentUser?.displayName || S.currentUser?.username || '',
                ...data,
            },
        };

        fetch(`${baseUrl}/functions/v1/kiosk-api/v1/internal/dispatch`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Firebase-Token': idToken,
            },
            body: JSON.stringify(payload),
        }).catch(() => {});
    } catch {
        // 키오스크 웹훅 발송 실패가 사용자 예약 흐름을 방해하지 않도록 무시
    }
}

export { dispatchKioskWebhook };
