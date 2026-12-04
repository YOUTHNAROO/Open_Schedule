import S from './state.js';
import { auth } from './firebase.js';
import { showToast } from './ui.js';

// ==================== ONESIGNAL PUSH (Web + Capacitor Native Android) ====================
function isNativeApp() {
    return Boolean(window.Capacitor?.isNativePlatform?.());
}

function getNativePush() {
    return isNativeApp() ? (window.Capacitor?.Plugins?.OneSignalPush || null) : null;
}

let _nativeInitPromise = null;
async function ensureNativeOneSignalInit() {
    const plugin = getNativePush();
    const appId = window.ENV && window.ENV.ONESIGNAL_APP_ID;
    if (!plugin || !appId) return false;
    if (!_nativeInitPromise) {
        _nativeInitPromise = plugin.initialize({ appId })
            .then(res => Boolean(res?.initialized))
            .catch(() => false);
    }
    const ok = await _nativeInitPromise;
    if (ok) window.__osPushOk = true;
    return ok;
}

// Init happens in the non-module <script> in <head> on Web, or via OneSignalPush plugin on Android.
async function initOneSignal() {
    if (!S.currentUser) return;
    const nativePush = getNativePush();
    if (nativePush) {
        try {
            const ok = await ensureNativeOneSignalInit();
            if (ok) await nativePush.login({ externalId: S.currentUser.id });
        } catch {}
        return;
    }
    if (!window.__osPushOk) return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function(OneSignal) {
        try { await OneSignal.login(S.currentUser.id); } catch {}
    });
}

async function logoutOneSignal() {
    const nativePush = getNativePush();
    if (nativePush) {
        try { await nativePush.logout(); } catch {}
        return;
    }
    if (!window.__osPushOk) return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function(OneSignal) {
        try { await OneSignal.logout(); } catch {}
    });
}

// 자체 한국어 안내 모달을 먼저 띄우고, '알림 켜기' 클릭 시에만 OS/브라우저 권한창 호출.
// OneSignal 자체 프롬프트/슬라이드다운(영어·스팸 느낌)은 index.html 의 init 옵션에서 전부 꺼 둔다.
async function promptPushPermission() {
    const nativePush = getNativePush();
    if (nativePush) {
        const ok = await ensureNativeOneSignalInit();
        if (!ok) {
            showToast('알림 기능이 아직 설정되지 않았어요. 관리자에게 문의해주세요.', 'error');
            return;
        }
        try {
            const status = await nativePush.getPermissionStatus();
            if (status?.granted) {
                if (S.currentUser) {
                    try {
                        await nativePush.optIn();
                        await nativePush.login({ externalId: S.currentUser.id });
                    } catch {}
                }
                showToast('이미 알림이 켜져 있어요.', 'info');
                return;
            }
            if (status && status.canRequest === false) {
                showToast('기기 설정에서 유스나루 알림을 허용해주세요.', 'info');
                await nativePush.openNotificationSettings();
                return;
            }
        } catch {}
        const modal = document.getElementById('push-permission-modal');
        if (!modal) { requestNativePushPermission(); return; }
        modal.classList.remove('hidden');
        return;
    }

    if (!window.__osPushOk) {
        showToast('지금은 알림을 켤 수 없어요. 페이지를 새로고침한 뒤 다시 시도해주세요.', 'error');
        return;
    }
    // 이미 허용/차단이 확정된 상태라면 권한창을 다시 띄워봐야 아무 일도 일어나지 않는다.
    // 사용자에게 현재 상태를 한국어로 알려주고 끝낸다.
    const perm = (typeof Notification !== 'undefined') ? Notification.permission : 'denied';
    if (perm === 'granted') { showToast('이미 알림이 켜져 있어요.', 'info'); return; }
    if (perm === 'denied') {
        showToast('브라우저에서 알림이 차단돼 있어요. 주소창의 자물쇠 아이콘 → 알림 → 허용으로 바꿀 수 있어요.', 'error');
        return;
    }
    const modal = document.getElementById('push-permission-modal');
    if (!modal) { requestNativePushPermission(); return; } // 모달 없으면 바로 네이티브
    modal.classList.remove('hidden');
}

// OS/브라우저 표준 권한창 호출 + 허용 시 OneSignal 구독 동기화
async function requestNativePushPermission() {
    const nativePush = getNativePush();
    if (nativePush) {
        try {
            const ok = await ensureNativeOneSignalInit();
            if (!ok) {
                showToast('알림 기능을 초기화할 수 없어요.', 'error');
                return;
            }
            const res = await nativePush.requestPermission({ fallbackToSettings: true });
            if (res?.granted) {
                try { await nativePush.optIn(); } catch {}
                try { if (S.currentUser) await nativePush.login({ externalId: S.currentUser.id }); } catch {}
                showToast('알림을 켰어요. 예약 소식이 있으면 알려드릴게요.', 'success');
            } else {
                showToast('기기 설정 → 앱 → 유스나루 → 알림에서 언제든 켤 수 있어요.', 'error');
            }
        } catch {
            showToast('알림을 켜는 중 문제가 생겼어요. 잠시 후 다시 시도해주세요.', 'error');
        }
        return;
    }

    try {
        let perm = (typeof Notification !== 'undefined') ? Notification.permission : 'denied';
        if (perm === 'default' && typeof Notification !== 'undefined') {
            perm = await Notification.requestPermission(); // OS 표준 다이얼로그
        }
        if (perm === 'granted') {
            window.OneSignalDeferred = window.OneSignalDeferred || [];
            window.OneSignalDeferred.push(async function (OneSignal) {
                try { await OneSignal.User.PushSubscription.optIn(); } catch {}
                try { if (S.currentUser) await OneSignal.login(S.currentUser.id); } catch {}
            });
            showToast('알림을 켰어요. 예약 소식이 있으면 알려드릴게요.', 'success');
        } else if (perm === 'denied') {
            showToast('브라우저에서 알림이 차단돼 있어요. 주소창의 자물쇠 아이콘 → 알림 → 허용으로 바꿀 수 있어요.', 'error');
        }
    } catch { showToast('알림을 켜는 중 문제가 생겼어요. 잠시 후 다시 시도해주세요.', 'error'); }
}

// 모달 버튼 1회 배선
function _wirePushPermModal() {
    const modal = document.getElementById('push-permission-modal');
    if (!modal || modal.dataset.wired) return;
    modal.dataset.wired = '1';
    const hide = () => modal.classList.add('hidden');
    document.getElementById('push-perm-later')?.addEventListener('click', hide);
    document.getElementById('push-perm-allow')?.addEventListener('click', () => { hide(); requestNativePushPermission(); });
    modal.addEventListener('click', (e) => { if (e.target === modal) hide(); });
}
if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _wirePushPermModal);
    else _wirePushPermModal();
}
window.promptPushPermission = promptPushPermission;

// 보안: OneSignal REST 키는 클라이언트에 두지 않는다. 서버(Edge Function)에서만 발송.
// 로그인 사용자의 Firebase idToken으로 인증한다.
async function sendOnesignalPush(externalUserIds, title, body) {
    if (!externalUserIds?.length) return;
    try {
        const user = auth.currentUser;
        if (!user) return;
        const idToken = await user.getIdToken();
        await fetch(`${window.ENV.SUPABASE_URL}/functions/v1/admin-auth`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${window.ENV.SUPABASE_ANON_KEY}` },
            body: JSON.stringify({ action: 'sendPush', idToken, externalUserIds, title, body }),
        });
    } catch {}
}


export { initOneSignal, logoutOneSignal, promptPushPermission, sendOnesignalPush };
