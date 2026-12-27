// The editor is a local draft. The parent never hands over auth tokens, and
// only loads the requested week's display fields after an administrator asks.
export function createEditorPanel(getAdmin, supabase, exit) {
  let frame = null;
  const close = () => {
    document.body.classList.remove('editing-schedule');
    frame?.remove();
    frame = null;
  };
  const open = () => {
    const admin = getAdmin();
    if (!admin) return;
    document.body.classList.add('editing-schedule');
    frame = document.createElement('iframe');
    frame.title = '주간 시간표 편집기';
    frame.src = './v2/#' + encodeURIComponent(admin.id);
    document.getElementById('panel-editor').replaceChildren(frame);
  };
  window.addEventListener('message', async (event) => {
    const admin = getAdmin();
    if (!admin || !frame || event.origin !== location.origin || event.source !== frame.contentWindow) return;
    const { type, week } = event.data || {};
    if (type === 'schedule-editor:close') return exit();
    if (type !== 'schedule-editor:read' || !/^20\d\d-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(week)) return;
    const message = { type: 'schedule-editor:rows', week };
    try {
      const { data, error } = await supabase
        .from('reservations')
        .select('day_id,room,hour,team_name,lesson_name,sheet_color,status')
        .eq('week_id', week);
      if (error) throw error;
      message.rows = data
        .filter((row) => !row.status || row.status === 'approved')
        .map((row) => ({
          day: row.day_id,
          room: row.room,
          hour: row.hour,
          title: row.lesson_name || row.team_name || '예약',
          fill: row.sheet_color,
        }));
    } catch {
      message.error = '예약을 불러오지 못했습니다. 연결 상태와 관리자 권한을 확인하세요.';
    }
    if (frame?.contentWindow === event.source && admin.id === getAdmin()?.id) {
      event.source.postMessage(message, event.origin);
    }
  });
  return { open, close };
}
