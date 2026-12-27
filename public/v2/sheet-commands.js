// Keyboard map is kept separate so the editor and its shortcut guide can be tested independently.
export function shortcutFor(event) {
  const { key, code, shiftKey: shift, altKey: alt, metaKey: meta, ctrlKey: ctrl } = event;
  const cmd = meta || ctrl;
  const k = /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : key.toLowerCase();
  if (shift && k === 'f2') return 'note';
  if (shift && k === 'f10') return 'contextHere';
  if (cmd && alt && k === 'm') return 'cellComment';
  if (cmd && alt && shift && k === 'a') return 'comments';
  if (cmd && alt && shift && k === 'h') return 'history';
  if ((alt && k === '/') || (alt && code === 'Slash')) return 'commands';
  if (cmd && code === 'Slash') return 'shortcut';
  if (cmd && code === 'Backslash') return 'formatClear';
  if (cmd && code === 'Semicolon') return shift ? 'stampTime' : 'stampDate';
  if ((ctrl || shift) && code === 'Space')
    return ctrl && shift ? 'selectAll' : ctrl ? 'selectCol' : 'selectRow';
  if (cmd && shift && code === 'Digit5') return 'percent';
  if (cmd && shift && code === 'Digit4') return 'won';
  if ((cmd || alt) && shift && code === 'Digit7') return 'border:all';
  if (alt && shift && code === 'Digit6') return 'border:';
  if (alt && shift && code === 'Digit5') return 'strike';
  if (cmd && shift) {
    const special = {
      e: 'align:center',
      r: 'align:right',
      l: 'align:left',
      x: 'strike',
      z: 'redo',
      h: 'replace',
      g: 'previous',
    };
    if (special[k]) return special[k];
  }
  if (!cmd || alt) return;
  return {
    d: 'fillDown',
    r: 'fillRight',
    a: 'selectAll',
    b: 'bold',
    i: 'italic',
    u: 'underline',
    z: 'undo',
    y: 'redo',
    s: 'save',
    p: 'print',
    f: 'search',
    o: 'open',
    h: 'replace',
    g: 'next',
    k: 'link',
  }[k];
}
export function stamp(time) {
  const d = new Date(),
    pad = (n) => String(n).padStart(2, '0');
  return time
    ? [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':')
    : [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
}

export function editingMenu(lists, meta, platform) {
  const alt = meta === '⌘' ? '⌥' : 'Alt+';
  const note = ['note', '메모 삽입 / 수정', 'add_comment', 'Shift+F2'];
  const comment = ['cellComment', '댓글 추가', 'comment', meta + alt + 'M'];
  const pages = ['파일', '수정', '보기', '삽입', '서식', '데이터', '도구', '도움말'];
  const filling = [
    ['fillDown', '아래로 채우기', 'table_rows', meta + 'D'],
    ['fillRight', '오른쪽으로 채우기', 'view_column', meta + 'R'],
  ];
  const special = [
    ['pasteValues', '값만 붙여넣기', 'content_paste_go', meta + 'Shift+V'],
    ['pasteFormats', '서식만 붙여넣기', 'format_paint'],
    ['pasteFormulas', '수식만 붙여넣기', 'functions'],
    ['transpose', '행과 열을 바꿔 붙여넣기', 'table_chart'],
  ];
  lists.specialPaste = special;
  lists['수정'].splice(
    lists['수정'].findIndex((row) => row?.[0] === 'pasteValues'),
    1,
    ['specialPaste', '선택하여 붙여넣기', 'content_paste_go', '›'],
    null,
    ...filling,
  );
  lists['수정'].push(
    ['search', '시트에서 찾기', 'search', meta + 'F'],
    ['workbookSearch', '전체 시트 검색', 'search'],
  );
  lists['보기'].unshift(
    ['history', '변경 내역', 'history', meta + alt + 'Shift+H'],
    ['notes', '메모 목록', 'comment'],
    null,
  );
  lists['서식'].push(
    ['number', '숫자 형식', 'functions', '›'],
    ['horizontal', '가로 정렬', 'format_align_left', '›'],
    ['vertical', '세로 정렬', 'vertical_align_center', '›'],
    ['borders', '테두리', 'border_all', '›'],
    ['rotate', '텍스트 회전', 'text_rotation_none'],
  );
  const add = [
    ['stampDate', '오늘 날짜', 'table_chart', meta + ';'],
    ['stampTime', '현재 시간', 'table_chart', meta + 'Shift+;'],
  ];
  lists['도구'].unshift(['commands', '메뉴 검색', 'search', alt + '/']);
  if (platform) {
    // These operations preserve the room and time axes and never submit a booking.
    lists['보기'] = lists['보기'].filter((item) => item?.[0] !== 'collapse');
    lists['보기'].unshift(['comments', '시트 댓글', 'comment', meta + alt + 'Shift+A']);
    lists['삽입'] = [
      comment,
      note,
      ['commentRequest', '댓글로 예약 신청', 'comment'],
      ['link', '링크 삽입', 'insert_link', meta + 'K'],
      null,
      ...add,
      null,
      ['functions', '함수', 'functions', '›'],
    ];
    lists['데이터'] = [
      ['trim', '공백 삭제', 'format_clear'],
      ['splitText', '텍스트를 열로 분할', 'view_column'],
      ['validation', '드롭다운 설정', 'table_rows'],
      ['removeValidation', '드롭다운 삭제', 'delete_outline'],
    ];
    lists['도구'].push(['preview', '예약 미리보기', 'visibility']);
    return pages;
  }
  lists['삽입'].push(null, ...add);
  lists['데이터'].push(
    ['splitText', '텍스트를 열로 분할', 'view_column'],
    ['validation', '드롭다운 설정', 'table_rows'],
    ['removeValidation', '드롭다운 삭제', 'delete_outline'],
  );
  lists.context.push(['specialPaste', '선택하여 붙여넣기', 'content_paste_go', '›']);
  return [...pages.slice(0, -1), '확장 프로그램', '도움말'];
}
