/**
 * 데모 전용 UI 조정 — 운영 코드(js/*.js)는 건드리지 않고 여기서만 덧입힌다.
 *
 *  1) 상단에 "체험판" 배너 표시
 *  2) 로그인/로그아웃/비밀번호 변경 등 계정 UI 숨김(데모엔 로그인 개념이 없음)
 *  3) 데모 범위에 맞게 커뮤니티/관리자 링크를 데모 페이지로 재연결하고,
 *     계정 기능만 숨긴다.
 */

// ui.js 의 showToast 는 전역에 노출돼 있지 않으므로 직접 import 해 쓴다(실패 시 alert 폴백).
let _toast = null;
import('/js/ui.js').then(m => { _toast = m.showToast; }).catch(() => {});
function notify(msg) {
  if (_toast) _toast(msg, 'info');
  else alert(msg);
}

function mountBanner() {
  if (document.getElementById('demo-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'demo-banner';
  bar.style.cssText =
    'position:sticky;top:0;z-index:60;display:flex;align-items:center;justify-content:center;gap:7px;' +
    'background:linear-gradient(90deg,#0f766e,#0d9488);color:#fff;' +
    'font-size:11.5px;font-weight:600;letter-spacing:-.01em;padding:7px 12px;line-height:1.35';
  // 좁은 화면에서는 짧은 문구만(줄바꿈으로 헤더가 밀리지 않게), 넓으면 전체 안내.
  bar.innerHTML =
    '<span style="background:rgba(255,255,255,.22);padding:2px 7px;border-radius:999px;' +
    'font-size:10px;font-weight:800;flex:0 0 auto">체험판</span>' +
    '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
    '<span class="demo-long">실제 예약은 저장되지 않아요 · 새로고침하면 처음 상태로 돌아갑니다</span>' +
    '<span class="demo-short">예약은 저장되지 않는 체험 화면입니다</span>' +
    '</span>';
  const st = document.createElement('style');
  st.textContent =
    '#demo-banner .demo-short{display:none}' +
    '@media (max-width:600px){#demo-banner .demo-long{display:none}#demo-banner .demo-short{display:inline}}';
  document.head.appendChild(st);
  document.body.insertBefore(bar, document.body.firstChild);
}

/** 계정 관련 UI 숨김. updateHeader() 가 헤더를 다시 그리므로 관찰해서 계속 적용한다. */
function stripAccountUI() {
  // 로그인 모달은 데모에서 절대 뜨지 않아야 한다.
  document.getElementById('login-modal')?.classList.add('hidden');
  ['logout-btn', 'chpw-btn', 'login-btn-h'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.style.display = 'none';
      el.classList.add('hidden');
      el.setAttribute('aria-hidden', 'true');
    }
  });
  // 모바일/데스크톱 헤더에 남는 계정 관련 링크도 방어적으로 숨긴다.
  document.querySelectorAll('[title="로그아웃"], [title="비밀번호 변경"]').forEach(el => {
    el.style.display = 'none';
    el.classList.add('hidden');
    el.setAttribute('aria-hidden', 'true');
  });
  document.querySelectorAll('a[href="admin.html"], a[href="/demo/admin.html"]').forEach(a => {
    a.classList.remove('hidden'); // 관리자 링크는 데모에서 실제 제공
  });
  document.querySelectorAll('[title="알림"]').forEach(el => {
    // 알림은 데모에서도 제공하므로 유지
  });
  // 상단 계정 칩 안의 로그아웃/관리자 제어는 별도 링크 정리에서 다시 맞춘다.
  // 비밀번호 변경 모달 자체도 제거
  document.getElementById('change-pw-modal')?.classList.add('hidden');

  // 운영 링크를 데모 링크로 재연결.
  const community = document.getElementById('btn-community');
  if (community) community.setAttribute('href', '/demo/community/home.html');
  document.querySelectorAll('a[href="admin.html"], a[href="/demo/admin.html"]').forEach(a => {
    a.setAttribute('href', '/demo/admin.html');
  });
  // 로그아웃은 숨겨졌지만 혹시 남아 있으면 데모 홈으로 이동만 하게 한다.
  const logout = document.getElementById('logout-btn');
  if (logout && !logout.dataset.demoSafe) {
    logout.dataset.demoSafe = '1';
    logout.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); location.href = '/demo/index.html'; }, true);
  }
}

function run() {
  mountBanner();
  stripAccountUI();
  // 헤더·사이드패널은 상태 변화마다 innerHTML 이 통째로 바뀐다 → 재적용 필요.
  // 링크가 어디에 다시 그려지든 잡히도록 body 전체를 관찰하되, 처리량은 dataset 플래그로 억제한다.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; stripAccountUI(); });
  }).observe(document.body, { childList: true, subtree: true });
  // 로그인 모달이 다시 열리려 해도 즉시 닫는다.
  const lm = document.getElementById('login-modal');
  if (lm) new MutationObserver(() => {
    if (!lm.classList.contains('hidden')) lm.classList.add('hidden');
  }).observe(lm, { attributes: true, attributeFilter: ['class'] });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
else run();
