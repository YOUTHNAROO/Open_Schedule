import { setupStaff } from './staff.js';
const gate = document.createElement('section');
gate.className = 'access-gate';
gate.textContent = '직원 계정을 확인하고 있습니다.';
gate.setAttribute('role', 'status');
document.body.append(gate);
document.body.classList.add('checking-access');
document.body.hidden = false;
function deny(text) {
  document.body.replaceChildren(gate);
  document.body.classList.remove('checking-access');
  gate.textContent = text;
  const link = document.createElement('a');
  link.href = '../?view=classic';
  link.target = '_top';
  link.textContent = '예약 홈으로 돌아가기';
  gate.append(document.createElement('p'), link);
  document.body.hidden = false;
}
async function start() {
  const { auth, onAuthStateChanged } = await import('../js/firebase.js');
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return deny('직원 계정으로 로그인한 뒤 열어 주세요.');
  let requiresStaff = false;
  const call = async (action, payload = {}) => {
    if (auth.currentUser?.uid !== user.uid) throw Error('다시 로그인해 주세요.');
    const response = await fetch(window.ENV.SUPABASE_URL + '/functions/v1/staff-schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: window.ENV.SUPABASE_ANON_KEY },
      body: JSON.stringify({ action, payload, idToken: await user.getIdToken() }),
    });
    if (response.status === 403 || response.status === 401) {
      deny(
        '시트 접근 권한이 필요합니다. 직원 관리자에게 교실 담당자 설정에서 시트 권한을 확인해 달라고 요청하세요.',
      );
      throw Error('직원 권한을 확인하세요.');
    }
    if (!response.ok) throw Error('신청 상태와 담당자 설정을 확인한 뒤 다시 시도하세요.');
    const data = await response.json();
    if (data.error) throw Error(data.error);
    if (requiresStaff && !data.staff) {
      location.replace('../');
      throw Error('직원 권한을 확인하세요.');
    }
    if (data.actor !== user.uid) throw Error('계정을 확인하세요.');
    return data;
  };
  const initial = await call('state');
  onAuthStateChanged(auth, (account) => {
    if (account?.uid !== user.uid) location.replace('../');
  });
  const session = {
    initial,
    call,
    token: async () => {
      if (auth.currentUser?.uid !== user.uid) throw Error('다시 로그인해 주세요.');
      return user.getIdToken();
    },
    deny: () => deny('활성 직원 계정만 시간표를 사용할 수 있습니다.'),
  };
  if (!initial.staff) {
    deny('교실 담당자 관리');
    if (initial.admin) setupStaff(session);
    return;
  }
  requiresStaff = true;
  const params = new URLSearchParams(location.search);
  if (initial.workbookId && params.get('mode') !== 'full' && !params.has('personal') && !params.has('demo')) {
    gate.textContent = '직원 공용 원본의 시트를 불러오고 있습니다.';
    try {
      const [{ archiveReader }, { fromBase64 }, result] = await Promise.all([
        import('./archive.js'),
        import('./workbook-source.js'),
        call('workbookRead'),
      ]);
      if (auth.currentUser?.uid !== user.uid) return;
      session.source = archiveReader(fromBase64(result.base64));
      session.source.version = initial.workbookId = result.workbookId;
    } catch {
      if (gate.querySelector('a')) return;
      deny('공용 원본을 열지 못했습니다. 다시 시도하거나 개인 파일을 열어 주세요.');
      const retry = document.createElement('a'),
        local = document.createElement('a');
      retry.textContent = '다시 시도';
      retry.href = location.href;
      const url = new URL(location.href);
      url.searchParams.set('personal', '1');
      local.href = url.href;
      local.textContent = '개인 파일 열기';
      gate.append(document.createElement('p'), retry, ' · ', local);
      return;
    }
  }
  gate.remove();
  document.body.classList.remove('checking-access');
  window.scheduleSession = session;
  await import('./editor.js');
}
start().catch((e) => {
  if (!gate.querySelector('a'))
    deny(
      e.message === '직원 권한을 확인하세요.'
        ? e.message
        : '직원 시간표 연결을 확인하세요. 관리자에게 문의해 주세요.',
    );
});
