/* 모달 배경 스크롤 잠금 — 모달이 열려 있는 동안 뒤 페이지가 스크롤되지 않게.
 * - showModal/hideModal 을 거치지 않고 classList 를 직접 토글하는 곳이 많아,
 *   호출부를 세는 대신 "지금 열린 모달이 있는가"를 DOM 변화로 감시한다.
 * - body position:fixed 방식은 모바일 하단바/고정요소 레이아웃을 흔들 수 있어
 *   html/body overflow:hidden 을 쓴다(스크롤 위치가 그대로 보존됨).
 * - 데스크톱에서 스크롤바가 사라지며 생기는 가로 밀림은 padding 으로 보정.
 * - 비모듈 스크립트: index.html / admin.html 에서 <script src> 로만 로드.
 */
(function () {
  if (window.__mslInit) return; window.__mslInit = true;

  // 모달/드로어 래퍼 후보. 내부 자식(예: confirm-modal-title)이 걸리지 않도록
  // 실제로 화면을 덮는 요소(.fixed 또는 커뮤니티식 wrap)만 인정한다.
  const SEL = '[id*="modal"],[id*="Modal"],[id*="drawer"],[id*="Drawer"],.modal-wrap,.sheet-wrap';

  function isOverlay(el) {
    if (el.classList.contains('modal-wrap') || el.classList.contains('sheet-wrap')) return true;
    return el.classList.contains('fixed') && el.classList.contains('inset-0');
  }
  function isVisible(el) {
    if (el.classList.contains('hidden')) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }
  function anyOpen() {
    let list;
    try { list = document.querySelectorAll(SEL); } catch { return false; }
    for (const el of list) if (isOverlay(el) && isVisible(el)) return true;
    return false;
  }

  let locked = false, pad = '';
  function lock() {
    if (locked) return;
    const sbw = window.innerWidth - document.documentElement.clientWidth;
    pad = document.body.style.paddingRight;
    if (sbw > 0) document.body.style.paddingRight = (parseFloat(getComputedStyle(document.body).paddingRight) || 0) + sbw + 'px';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    locked = true;
  }
  function unlock() {
    if (!locked) return;
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    document.body.style.paddingRight = pad;
    locked = false;
  }

  let queued = false;
  function sync() {
    queued = false;
    (anyOpen() ? lock : unlock)();
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(sync);
    setTimeout(sync, 60); // rAF 가 안 도는 상황(비표시 탭 등) 대비
  }

  function init() {
    // 모달의 class/style 변경 + 동적으로 추가되는 모달까지 감시
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'],
    });
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
