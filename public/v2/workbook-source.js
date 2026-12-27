// Whole-workbook transfer is distinct from local, per-tab edits and the live journal.
export function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(binary);
}

export function fromBase64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

export function tabCounts(tabs) {
  const monthly = tabs.filter((t) => t.month).length;
  const hidden = tabs.filter((t) => t.hidden).length;
  return '월별 ' + monthly + '개 · 보조 ' + (tabs.length - monthly) + '개 · 숨김 ' + hidden + '개 포함';
}

// Keep at most one sheet alive while validating. A broken tab must be reported
// before an administrator can make the workbook the staff starting point.
export async function inspectWorkbook(source, progress = () => true) {
  const stats = { cells: 0, merges: 0, notes: 0, formulas: 0 };
  for (const tab of source.tabs) {
    if (!progress(tab)) return;
    await new Promise((next) => setTimeout(next, 0));
    try {
      const s = source.readTab(tab.i);
      for (const c of Object.values(s.cells)) {
        if (c.v != null && c.v !== '') stats.cells++;
        if (c.v?.startsWith('=')) stats.formulas++;
        if (c.note != null) stats.notes++;
      }
      stats.merges += Object.keys(s.merges).length;
    } catch (err) {
      throw Error(tab.name + ' 시트 확인 실패 · ' + err.message);
    }
  }
  return stats;
}

export function totals(stats) {
  const n = (key) => stats[key].toLocaleString('ko-KR');
  return (
    '내용 셀 ' +
    n('cells') +
    '개 · 병합 ' +
    n('merges') +
    '개 · 메모 ' +
    n('notes') +
    '개' +
    (stats.formulas ? ' · 수식 ' + n('formulas') + '개' : '')
  );
}
