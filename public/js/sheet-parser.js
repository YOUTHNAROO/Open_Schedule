/**
 * 유스나루 구글 스프레드시트 파서 (공용 모듈 — 브라우저 admin.html & Node CLI 겸용)
 *
 * 지원 규칙 (2026년 11월 실제 시트 기반):
 * 1. 월~금 날짜 미지정 정규 일정 → 예약시스템 공통 고정일정(fixed_schedules)
 * 2. 날짜가 적힌 예약(11/21(토), 11.24.(화), 복수 날짜, 1·3주/2·4주 등) → 해당 주차(week_id)·요일(day_id) 예약(reservations)
 * 3. 하단/끝부분의 (이름) → 담당 선생님 이름(leader_name / user_name)으로 반영 (요일·인원·시간·전화번호 괄호 제외)
 * 4. 셀 바탕색 → 특정 부서가 관리하는 실/프로그램(sheet_color, sheet_owner, department)으로 자동 매핑
 *    - 텍스트가 비어 있어도 바탕색이 칠해진 셀은 해당 부서 관리 실 슬롯으로 인식
 * 5. 30분 2행 병합 구조(예: R6~R7 = 09:00~09:50) 및 취소선(strikethrough) 지원
 */

export const HOURS = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];

export const ALL_ROOMS = [
  '체육관',
  '건강나루', '피아노나루', '소리나루',
  '상상나루', '생각나루', '창의나루', '세미나실', '키움나루', '사랑나루', '나루지기', '멀티미디어',
  '콤마', '콤마 스튜디오',
  '링키', '행복나루', '동행나루',
  '신나루', '빛나루',
  '미디어나루', '방송나루', '스튜디오M', '스튜디오H',
];

export const DAY_NAME_TO_ID = {
  '월요일': 'mon', '화요일': 'tue', '수요일': 'wed', '목요일': 'thu',
  '금요일': 'fri', '토요일': 'sat', '일요일': 'sun',
  '월': 'mon', '화': 'tue', '수': 'wed', '목': 'thu', '금': 'fri', '토': 'sat', '일': 'sun',
};

export const WEEKDAY_IDS = ['mon', 'tue', 'wed', 'thu', 'fri'];
export const DAY_INDEX_TO_ID = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// 스프레드시트 2행 운영 안내 기반 — 공간별 기본 관리 부서
export const ROOM_DEPARTMENT_MAP = {
  '체육관': { dept: '생활체육팀', manager: '김동진' },
  '건강나루': { dept: '생활체육팀', manager: '김동진' },
  '신나루': { dept: '방과후아카데미', manager: '이순지' },
  '빛나루': { dept: '방과후아카데미', manager: '이순지' },
  '미디어나루': { dept: '특화사업팀', manager: '정호용' },
  '방송나루': { dept: '특화사업팀', manager: '정호용' },
  '스튜디오M': { dept: '특화사업팀', manager: '정호용' },
  '스튜디오H': { dept: '특화사업팀', manager: '정호용' },
  '나루지기': { dept: '청소년종합지원팀', manager: '김은태' },
  '멀티미디어': { dept: '청소년종합지원팀', manager: '김은태' },
  '콤마': { dept: '청소년종합지원팀', manager: '김은태' },
  '콤마 스튜디오': { dept: '청소년종합지원팀', manager: '김은태' },
  '링키': { dept: '청소년종합지원팀', manager: '김은태' },
  '행복나루': { dept: '청소년종합지원팀', manager: '김은태' },
  '동행나루': { dept: '청소년종합지원팀', manager: '김은태' },
  '피아노나루': { dept: '평생학습팀', manager: '장지혜' },
  '소리나루': { dept: '평생학습팀', manager: '장지혜' },
  '상상나루': { dept: '평생학습팀', manager: '장지혜' },
  '생각나루': { dept: '평생학습팀', manager: '장지혜' },
  '창의나루': { dept: '평생학습팀', manager: '장지혜' },
  '세미나실': { dept: '평생학습팀', manager: '장지혜' },
  '키움나루': { dept: '평생학습팀', manager: '장지혜' },
  '사랑나루': { dept: '평생학습팀', manager: '장지혜' },
};

// 실제 2026년 11월 시트에서 추출한 셀 바탕색 → 관리 부서/담당자 기본 매핑
export const DEFAULT_SHEET_COLOR_MAP = {
  '#ffe6dd': { dept: '평생학습팀', manager: '장지혜', label: '평생학습팀' },
  '#fff2cc': { dept: '평생학습팀', manager: '장지혜', label: '평생학습팀 (특강·성장지원단)' },
  '#c9daf8': { dept: '평생학습팀', manager: '장지혜', label: '평생학습팀 (진로지도사)' },
  '#b6d7a8': { dept: '생활체육팀', manager: '김동진', label: '생활체육팀 (체육관)' },
  '#d9d2e9': { dept: '생활체육팀', manager: '김동진', label: '생활체육팀 (건강나루)' },
  '#f6b26b': { dept: '생활체육팀', manager: '김동진', label: '생활체육팀 (하프타임)' },
  '#0066cc': { dept: '청소년종합지원팀', manager: '김은태', label: '청소년종합지원팀 (다힘)' },
  '#cfe2f3': { dept: '청소년종합지원팀', manager: '김은태', label: '청소년종합지원팀 (청소년전용공간)' },
  '#ffb7d5': { dept: '청소년종합지원팀', manager: '김은태', label: '청소년종합지원팀 (행복동행학교)' },
  '#00ff00': { dept: '청소년종합지원팀', manager: '김은태', label: '청소년종합지원팀 (진스)' },
  '#ff00ff': { dept: '청소년종합지원팀', manager: '김은태', label: '청소년종합지원팀 (마스코트)' },
  '#ffcc00': { dept: '방과후아카데미', manager: '이순지', label: '방과후아카데미' },
  '#ffd966': { dept: '방과후아카데미', manager: '이순지', label: '방과후아카데미 (주말·특강)' },
  '#c27ba0': { dept: '방과후아카데미', manager: '이순지', label: '방과후아카데미' },
  '#ffff00': { dept: '특화사업팀', manager: '정호용', label: '특화사업팀 · 전용실' },
};

// 활동단 이름 매칭(부분 매칭 포함)
export const KNOWN_TEAM_RULES = [
  { id: 'narujigi', name: '나루지기', re: /나루지기|청소년\s*운영\s*위원회/ },
  { id: 'dahim', name: '다힘', re: /다힘/ },
  { id: 'story', name: '진로스토리텔러', re: /진로스토리텔러|진스(?![가-힣])/ },
  { id: 'ynbc-univ', name: '대학생미디어', re: /대학생\s*미디어|YNBC\s*대학생/i },
  { id: 'mascot', name: '마스코트', re: /마스코트/ },
  { id: 'mulyuol', name: '물여울', re: /물여울/ },
  { id: 'halftime', name: '하프타임', re: /하프타임/ },
  { id: 'ynbc', name: '청소년방송국', re: /청소년방송국|YNBC/i },
];

// 부서 약칭 괄호 매핑
const DEPT_SHORTHAND_MAP = {
  '평생': '평생학습팀',
  '운영': '운영지원팀',
  '생체': '생활체육팀',
  '진로': '진로담당',
  '독서': '독서담당',
  '특화': '특화사업팀',
  '방카': '방과후아카데미',
};

// 담당자 이름이 아닌 괄호 패턴 (요일·인원·시간대·전화번호·월/화살표·시설설명 등)
const NON_TEACHER_PAREN_RE = /^(?:[월화수목금토일]|오전|오후|호리존|\d+\s*명|\d+[-~]\d+|\d{1,2}\s*시.*|\d{1,2}:\d{2}.*|\d{3,4}-\d{4}|.*(?:→|->|\d+\s*월).*)$/;

// 괄호 없이 단독 표기되는 센터 직원/담당자 이름 목록 (예: "10/10 11시~14시 사론 몽땅크루", "매주목 방카 4시~6시 이순지")
const KNOWN_STAFF_NAMES = [
  '김정담', '박선주', '이지원', '이순지', '김은태', '장지혜', '김동진', '정호용',
  '안채영', '박재민', '김승한', '사론', '정담', '호용', '채영', '설헌', '가람', '순지', '쫑구',
];

export function normalizeHexColor(color) {
  const c = String(color || '').trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(c)) return '';
  if (c === '#ffffff' || c === '#000000') return '';
  return c;
}

export function normalizeRoomName(raw) {
  const cleaned = String(raw || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  // 정확히 일치
  const exact = ALL_ROOMS.find(r => r.replace(/\s+/g, '') === cleaned.replace(/\s+/g, ''));
  return exact || '';
}

export function normalizeHourSlot(rawTime) {
  const first = String(rawTime || '').replace(/\r?\n/g, '').split(/[~-]/)[0].replace(/\s+/g, '').trim();
  const m = first.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const hh = String(parseInt(m[1], 10)).padStart(2, '0') + ':00';
  return HOURS.includes(hh) ? hh : '';
}

export function getWeekId(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  const week1 = new Date(d.getFullYear(), 0, 4);
  const wn = 1 + Math.round(((d - week1) / 864e5 - 3 + (week1.getDay() + 6) % 7) / 7);
  return `${d.getFullYear()}-W${String(wn).padStart(2, '0')}`;
}

export function formatIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseTabYearMonth(sheetName) {
  const m = String(sheetName || '').match(/(\d{4})\s*년\s*(\d{1,2})\s*월/);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export function resolveDepartmentByColor(color, room, customColorMap = null) {
  const hex = normalizeHexColor(color);
  const map = { ...DEFAULT_SHEET_COLOR_MAP, ...(customColorMap || {}) };
  // 노란색(#ffff00)은 나루지기 vs 2층 공작소 구분
  if (hex === '#ffff00' && room === '나루지기' && !(customColorMap && customColorMap['#ffff00'])) {
    return { dept: '청소년종합지원팀', manager: '김은태', label: '청소년종합지원팀 (나루지기)', ownerText: '청소년종합지원팀 (김은태)' };
  }
  const hit = hex ? map[hex] : null;
  if (hit) {
    if (typeof hit === 'string') {
      return { dept: hit, manager: '', label: hit, ownerText: hit };
    }
    const dept = hit.dept || hit.label || '';
    const manager = hit.manager || '';
    const label = hit.label || dept;
    const ownerText = manager ? `${dept} (${manager})` : label;
    return { dept, manager, label, ownerText };
  }
  const byRoom = ROOM_DEPARTMENT_MAP[room];
  if (byRoom) {
    return {
      dept: byRoom.dept,
      manager: byRoom.manager,
      label: byRoom.dept,
      ownerText: `${byRoom.dept} (${byRoom.manager})`,
    };
  }
  return { dept: '', manager: '', label: '', ownerText: '' };
}

export function matchKnownTeam(title) {
  const s = String(title || '');
  for (const rule of KNOWN_TEAM_RULES) {
    if (rule.re.test(s)) return { teamId: rule.id, teamName: rule.name };
  }
  return { teamId: 'external', teamName: '' };
}

/**
 * 하단/끝부분의 (이름) 을 담당 선생님 이름으로 추출.
 * - 요일 `(월)~(일)`, 시간 `(10시~12시)`, 인원 `(16명)`, 전화번호 `(3153-1662)`, `(오전)` 등은 제외
 * - `* ...` 형태의 각주/비고 줄은 note로 분리
 */
export function extractTeacherAndTitle(rawBlock) {
  const rawLines = String(rawBlock || '')
    .replace(/\r/g, '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);

  const noteLines = [];
  const bodyLines = [];
  for (const line of rawLines) {
    if (line.startsWith('*') || line.startsWith('※')) {
      noteLines.push(line);
    } else {
      bodyLines.push(line);
    }
  }

  let teacherName = '';
  let teacherDept = '';

  // 1) 하단에서부터 단독 "(이름)" 줄 탐색 (가장 흔한 패턴: "파워\n에어로빅\n09A\n(김지민)")
  for (let i = bodyLines.length - 1; i >= 0; i--) {
    const mStandalone = bodyLines[i].match(/^\(\s*([^()]{1,20})\s*\)$/);
    if (mStandalone) {
      const cand = mStandalone[1].trim();
      if (NON_TEACHER_PAREN_RE.test(cand)) continue;
      // "방과후\n아카데미\n(하모니카)" 처럼 중간 과목명인 경우는 제외
      if (/^(하모니카|피아노|바이올린|드럼|기타|미술|요가|발레|탁구|농구|배드민턴)$/.test(cand)) continue;
      if (DEPT_SHORTHAND_MAP[cand]) {
        teacherDept = DEPT_SHORTHAND_MAP[cand];
        teacherName = teacherName || DEPT_SHORTHAND_MAP[cand];
      } else {
        teacherName = cand;
      }
      bodyLines.splice(i, 1);
      break;
    }
  }

  // 2) 단독 줄에 없었다면 줄 끝의 "(이름)" 탐색 (예: "색연필로 캐릭터 그리기 (김경숙)", "원데이(채영)", "아윌 대관(설헌)")
  if (!teacherName) {
    for (let i = bodyLines.length - 1; i >= 0; i--) {
      const mEnd = bodyLines[i].match(/\(\s*([^()]{1,20})\s*\)\s*$/);
      if (mEnd) {
        const cand = mEnd[1].trim();
        if (NON_TEACHER_PAREN_RE.test(cand)) continue;
        if (/^(하모니카|피아노|바이올린|드럼|기타|미술|요가|발레|탁구|농구|배드민턴)$/.test(cand)) continue;
        if (DEPT_SHORTHAND_MAP[cand]) {
          teacherDept = DEPT_SHORTHAND_MAP[cand];
          teacherName = DEPT_SHORTHAND_MAP[cand];
        } else {
          teacherName = cand;
        }
        bodyLines[i] = bodyLines[i].slice(0, mEnd.index).trim();
        if (!bodyLines[i]) bodyLines.splice(i, 1);
        break;
      }
    }
  }

  // 3) 본문 중간에 "(평생)" 같은 부서 약칭 단독 줄이 남아 있으면 부서로 추출
  for (let i = bodyLines.length - 1; i >= 0; i--) {
    const mDept = bodyLines[i].match(/^\(\s*([^()]{1,10})\s*\)$/);
    if (mDept && DEPT_SHORTHAND_MAP[mDept[1].trim()]) {
      if (!teacherDept) teacherDept = DEPT_SHORTHAND_MAP[mDept[1].trim()];
      if (!teacherName) teacherName = DEPT_SHORTHAND_MAP[mDept[1].trim()];
      bodyLines.splice(i, 1);
    }
  }

  // 4) 괄호 없이 앞/뒤 단독 토큰으로 적힌 직원 이름 탐색 (예: "10/10 11시~14시 사론 몽땅크루", "방카 4시~6시 이순지")
  if (!teacherName && bodyLines.length) {
    const joined = bodyLines.join('\n');
    for (const staff of KNOWN_STAFF_NAMES) {
      const re = new RegExp(`(?:^|[\\s\\n])${staff}(?=$|[\\s\\n])`);
      if (re.test(joined)) {
        // 직원 이름이 단독 전체 제목이 아닐 때만 담당자로 분리
        const without = joined.replace(re, ' ').replace(/[ \t]+/g, ' ').trim();
        if (without && without.replace(/[\d\/\.:\-~시월일()\[\]\s]/g, '').length >= 2) {
          teacherName = staff;
          bodyLines.length = 0;
          without.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => bodyLines.push(l));
          break;
        }
      }
    }
  }

  // 방카 → 방과후아카데미 정규화 (줄임말)
  const title = bodyLines
    .join(' ')
    .replace(/(^|\s)방카(?=\s|$)/g, '$1방과후아카데미')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    title,
    teacherName,
    teacherDept,
    note: noteLines.join(' ').trim(),
  };
}

/**
 * 블록 텍스트에서 시간 범위 추출 ("10~13시", "13시~15시", "10:00~13:00", "9:30~12:00", "14~16", "13시~", "16시-18시")
 */
export function extractTimeRange(text, fallbackHours) {
  let working = text;
  let startH = null;
  let endH = null;
  let timeNote = '';

  const patterns = [
    // 10:00~13:00 또는 9:30~12:00 또는 10:00-13:00
    /(\d{1,2})\s*:\s*(\d{2})\s*[~-]\s*(\d{1,2})\s*:\s*(\d{2})/,
    // 13시~15시, 10시~ 12시, 16시-18시, 10~13시
    /(\d{1,2})\s*시?\s*[~-]\s*(\d{1,2})\s*시/,
    // 14~16 (시간 숫자가 8~22 범위일 때만; 날짜 10/22~11/19 와 구분하기 위해 앞뒤 / . 제외)
    /(?<![\/\.\d])(\d{1,2})\s*[~-]\s*(\d{1,2})(?![\/\.\d월주명])/,
    // 13시~ (종료 미기재)
    /(\d{1,2})\s*시\s*[~-](?!\s*\d)/,
  ];

  let matched = null;
  let patIdx = -1;
  for (let i = 0; i < patterns.length; i++) {
    const m = working.match(patterns[i]);
    if (!m) continue;
    const h1 = parseInt(m[1], 10);
    if (i === 0) {
      const m1 = parseInt(m[2], 10);
      const h2 = parseInt(m[3], 10);
      const m2 = parseInt(m[4], 10);
      if (h1 >= 7 && h1 <= 22 && h2 >= 7 && h2 <= 23) {
        startH = h1;
        endH = m2 > 0 ? Math.min(22, h2 + 1) : h2;
        if (m1 > 0 || m2 > 0) timeNote = `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}~${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`;
        matched = m[0]; patIdx = i; break;
      }
    } else if (i === 1 || i === 2) {
      let a = h1;
      let b = parseInt(m[2], 10);
      // "4시~6시" 처럼 오후 12시간제 표기 보정
      const fbStart = fallbackHours.length ? parseInt(fallbackHours[0], 10) : 9;
      if (a >= 1 && a <= 8 && b >= 1 && b <= 9 && fbStart >= 12) {
        a += 12; b += 12;
      }
      if (a >= 8 && a <= 21 && b > a && b <= 22) {
        startH = a; endH = b;
        matched = m[0]; patIdx = i; break;
      }
    } else if (i === 3) {
      if (h1 >= 8 && h1 <= 21) {
        startH = h1;
        // 종료시간이 열려 있으면 셀 끝시간 사용, 아니면 +2시간
        const fbEnd = fallbackHours.length ? parseInt(fallbackHours[fallbackHours.length - 1], 10) + 1 : Math.min(22, h1 + 2);
        endH = fbEnd > startH ? fbEnd : Math.min(22, startH + 2);
        matched = m[0]; patIdx = i; break;
      }
    }
  }

  let hours = [...fallbackHours];
  if (startH !== null && endH !== null && endH > startH) {
    hours = [];
    for (let h = Math.max(9, startH); h < Math.min(22, endH); h++) {
      hours.push(`${String(h).padStart(2, '0')}:00`);
    }
    if (!hours.length) hours = [...fallbackHours];
    if (matched) {
      working = working.replace(matched, ' ');
    }
  }
  return { hours, cleanedText: working, timeNote, matched };
}

/**
 * 블록 텍스트에서 명시적 날짜들 또는 N째주 반복 추출
 */
function extractDatesAndRecurrence(text, { baseYear, baseMonth, fallbackDayId }) {
  let working = text;
  const dates = [];
  const seenIso = new Set();

  const addDate = (m, d) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return;
    // 연말(11~12월) 탭에 1월 날짜가 있으면 다음 해로 보정
    let y = baseYear;
    if (baseMonth >= 10 && m <= 2) y = baseYear + 1;
    else if (baseMonth <= 2 && m >= 11) y = baseYear - 1;
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1 || dt.getDate() !== d) return;
    const iso = formatIsoDate(dt);
    if (!seenIso.has(iso)) {
      seenIso.add(iso);
      dates.push({
        date: dt,
        iso,
        weekId: getWeekId(dt),
        dayId: DAY_INDEX_TO_ID[dt.getDay()],
        label: `${m}/${d}(${['일', '월', '화', '수', '목', '금', '토'][dt.getDay()]})`,
      });
    }
  };

  // Case A: 기간 + 매주 요일 반복 ("10/22~11/19 매주 화, 목")
  const rangeWeekly = working.match(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})\s*[~-]\s*(\d{1,2})\s*[\/\.]\s*(\d{1,2})\s*\.?\s*(?:매주\s*([월화수목금토일,\s·]+))?/);
  if (rangeWeekly) {
    const m1 = parseInt(rangeWeekly[1], 10), d1 = parseInt(rangeWeekly[2], 10);
    const m2 = parseInt(rangeWeekly[3], 10), d2 = parseInt(rangeWeekly[4], 10);
    const dayLetters = (rangeWeekly[5] || '').match(/[월화수목금토일]/g);
    const targetDayIds = dayLetters ? dayLetters.map(ch => DAY_NAME_TO_ID[ch]) : [fallbackDayId];
    let y1 = baseYear, y2 = baseYear;
    if (baseMonth >= 10 && m2 <= 2) y2 = baseYear + 1;
    const startDt = new Date(y1, m1 - 1, d1);
    const endDt = new Date(y2, m2 - 1, d2);
    if (startDt <= endDt && (endDt - startDt) <= 120 * 864e5) {
      for (let cur = new Date(startDt); cur <= endDt; cur.setDate(cur.getDate() + 1)) {
        const curDayId = DAY_INDEX_TO_ID[cur.getDay()];
        if (targetDayIds.includes(curDayId)) {
          addDate(cur.getMonth() + 1, cur.getDate());
        }
      }
      working = working.replace(rangeWeekly[0], ' ');
      return { dates, cleanedText: working, isWeeklyExplicit: false, recurrenceNote: rangeWeekly[0].trim() };
    }
  }

  // Case B: "1·3주", "2,4주", "2/4주", "매월 1주" 등 주차 반복 (날짜가 아니고 N번째 주!)
  // 주의: "2/4주"를 2월 4일로 오인하지 않도록 날짜 매칭보다 먼저 처리!
  let recurrenceNote = '';
  const nthWeekMatch = working.match(/(?:매월\s*)?([1-5](?:\s*[,·\/]\s*[1-5])*)\s*주(?:차)?/);
  if (nthWeekMatch) {
    const weeksNums = nthWeekMatch[1].split(/[,·\/]/).map(x => parseInt(x.trim(), 10)).filter(n => n >= 1 && n <= 5);
    recurrenceNote = nthWeekMatch[0].trim();
    working = working.replace(nthWeekMatch[0], ' ');
    // 해당 월에서 fallbackDayId 요일의 N번째 출현 날짜 계산
    const targetDow = DAY_INDEX_TO_ID.indexOf(fallbackDayId);
    if (targetDow >= 0 && weeksNums.length) {
      let occ = 0;
      const daysInMonth = new Date(baseYear, baseMonth, 0).getDate();
      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const dt = new Date(baseYear, baseMonth - 1, dayNum);
        if (dt.getDay() === targetDow) {
          occ++;
          if (weeksNums.includes(occ)) addDate(baseMonth, dayNum);
        }
      }
    }
    return { dates, cleanedText: working, isWeeklyExplicit: false, recurrenceNote };
  }

  // Case C-1: 한글 "M월 D일" 형식 ("6월12일", "11월 20일", "10월24,31일")
  const korDateRe = /(\d{1,2})\s*월\s*(\d{1,2})(?:\s*[,·]\s*(\d{1,2}))*\s*일/g;
  const korMatches = [...working.matchAll(korDateRe)];
  for (const km of korMatches) {
    const mo = parseInt(km[1], 10);
    const dayNums = km[0].replace(/^\d{1,2}\s*월/, '').match(/\d{1,2}/g) || [];
    for (const ds of dayNums) addDate(mo, parseInt(ds, 10));
    working = working.replace(km[0], ' ');
  }

  // Case C-2: 명시적 월/일 날짜들 ("11/21(토)", "11.24.(화)", "12/5", "11/3(화), 11/17(화)", 이어지는 "14(토) 21(토)")
  // 먼저 M/D 또는 M.D 패턴 모두 탐색
  let lastMonth = null;
  const fullDateRe = /(?<![:\d])(\d{1,2})\s*[\/\.]\s*(\d{1,2})\.?\s*(?:\(\s*[월화수목금토일]\s*\))?,?/g;
  const fullMatches = [...working.matchAll(fullDateRe)];
  for (const m of fullMatches) {
    const mo = parseInt(m[1], 10);
    const da = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      lastMonth = mo;
      addDate(mo, da);
      working = working.replace(m[0], ' ');
    }
  }

  // 앞선 월을 이어받는 "14(토)", "21(토)" 패턴 (예: "11/7(토)\n14(토)\n21(토)")
  if (lastMonth !== null) {
    const contDayRe = /(?<![:\d\/\.])(\d{1,2})\s*\(\s*[월화수목금토일]\s*\),?/g;
    const contMatches = [...working.matchAll(contDayRe)];
    for (const m of contMatches) {
      const da = parseInt(m[1], 10);
      if (da >= 1 && da <= 31) {
        addDate(lastMonth, da);
        working = working.replace(m[0], ' ');
      }
    }
  }

  const isWeeklyExplicit = /매주/.test(working);
  if (isWeeklyExplicit) {
    working = working.replace(/매주\s*[월화수목금토일]?/g, ' ');
  }

  return { dates, cleanedText: working, isWeeklyExplicit, recurrenceNote };
}

/**
 * 한 셀의 텍스트를 빈 줄(\n\n) 기준으로 여러 일정 블록으로 분리하고,
 * 날짜·시간·담당 선생님 이름·팀 매칭까지 완료해 반환한다.
 */
export function parseCellContentAdvanced(rawText, ctx) {
  const { baseYear, baseMonth, dayId, fallbackHours, room, sheetColor, deptInfo, strikethrough } = ctx;
  const text = String(rawText || '').replace(/\r/g, '').trim();
  if (!text || /^[\-ㅡ_=]+$/.test(text)) return [];

  // 1) 빈 줄로 1차 분리 후, 빈 줄 없이 줄바꿈으로 이어진 복수 날짜 이벤트도 2차 분리
  //    예: "10/10 11시~14시 사론\n몽땅크루\n10/17 10시~12시\n평생 (김정담)\n12/5 (토)평생 보컬 수업 (10시~12시) 신나루"
  const lineStartsDateRe = /^(?:\d{1,2}\s*[\/\.]\s*\d{1,2}(?!\s*주)|\d{1,2}\s*월\s*\d{1,2}\s*일)/;
  const isPureDateLine = (l) => !l
    .replace(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})\.?\s*(?:\(\s*[월화수목금토일]\s*\))?,?/g, '')
    .replace(/(\d{1,2})\s*\(\s*[월화수목금토일]\s*\),?/g, '')
    .replace(/[\s,·]+/g, '');

  const splitByInlineDates = (block) => {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length <= 1) return [block];
    const sub = [];
    let buf = [];
    let bufHasNonDateContent = false;
    let bufHasDate = false;
    for (const line of lines) {
      const startsDate = lineStartsDateRe.test(line);
      const pureDate = isPureDateLine(line);
      // 이미 내용(제목/시간 등)이 쌓여 있는데 새 날짜로 시작하는 줄이 나오면 새 일정으로 분리
      if (startsDate && buf.length > 0 && bufHasNonDateContent && (bufHasDate || !pureDate)) {
        sub.push(buf.join('\n'));
        buf = [line];
        bufHasDate = true;
        bufHasNonDateContent = !pureDate;
      } else {
        buf.push(line);
        if (startsDate) bufHasDate = true;
        if (!pureDate) bufHasNonDateContent = true;
      }
    }
    if (buf.length) sub.push(buf.join('\n'));
    return sub;
  };

  const rawChunks = text.split(/\n\s*\n+/).map(s => s.trim()).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < rawChunks.length; i++) {
    const cur = rawChunks[i];
    // 날짜 줄들로만 구성된 블록이면 다음 블록에 병합
    const strippedDates = cur
      .replace(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})\.?\s*(?:\(\s*[월화수목금토일]\s*\))?,?/g, '')
      .replace(/\s+/g, '');
    if (!strippedDates && i + 1 < rawChunks.length) {
      rawChunks[i + 1] = cur + '\n' + rawChunks[i + 1];
      continue;
    }
    // "-목요랩 (진로)" 처럼 하이픈 부가 설명만 단독 분리된 경우 앞 블록에 합침
    if (/^[-·•]/.test(cur) && chunks.length > 0 && !/\d{1,2}[\/\.]\d{1,2}/.test(cur)) {
      chunks[chunks.length - 1] += '\n' + cur;
      continue;
    }
    for (const sc of splitByInlineDates(cur)) chunks.push(sc);
  }

  const results = [];
  for (const chunk of chunks) {
    // 홈페이지 연동이 시트에 기록한 블록은 구글시트 역파싱에서 제외 (중복/핑퐁 방지)
    if (chunk.includes('[홈페이지')) continue;
    // 1. 먼저 담당 선생님 이름 추출 (요일 괄호 (토) 등은 무시됨)
    const { title: textWithoutTeacher, teacherName, teacherDept, note: extraNote } = extractTeacherAndTitle(chunk);

    // 2. 날짜 / 주차 반복 추출
    const { dates, cleanedText: afterDates, isWeeklyExplicit, recurrenceNote } = extractDatesAndRecurrence(
      textWithoutTeacher,
      { baseYear, baseMonth, fallbackDayId: dayId }
    );

    // 3. 시간 범위 추출
    const { hours, cleanedText: afterTime, timeNote } = extractTimeRange(afterDates, fallbackHours);

    // 3-1. 병합 셀 안에 특정 교실명이 명시된 경우 (예: "12/5 평생 보컬 수업 신나루", "12/5 방카 10시~빛나루")
    //      명시된 교실이 현재 열(room)과 다르면 이 열에서는 건너뛰고, 일치하면 제목에서 중복 교실명 정리
    const explicitRooms = ALL_ROOMS.filter(r => r.length >= 2 && afterTime.includes(r) && !new RegExp(`→\\s*${r}`).test(chunk));
    if (explicitRooms.length > 0 && !explicitRooms.includes(room)) {
      continue;
    }

    // 4. 남은 텍스트 정리 → 프로그램/예약명
    let title = afterTime
      .replace(/\(\s*[월화수목금토일]\s*\)/g, '')
      .replace(/\(\s*\)/g, '')
      .replace(/\s*\/\s*$/, '')
      .replace(/^\s*\/\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (explicitRooms.length === 1 && explicitRooms[0] === room) {
      const strippedRoom = title.replace(new RegExp(`\\s*${room}\\s*$`), '').trim();
      if (strippedRoom.length >= 2) title = strippedRoom;
    }
    if (!title) title = textWithoutTeacher.replace(/\s+/g, ' ').trim();
    if (!title) continue;

    // 부서 전용 약칭 보정 ("방과후아카데미"가 제목이면 department 보강)
    const matchedTeam = matchKnownTeam(title);
    let effectiveDept = teacherDept || deptInfo.dept || '';
    if (title.includes('방과후아카데미')) effectiveDept = '방과후아카데미';
    else if (/^평생(?:\s|$|-)/.test(title)) effectiveDept = '평생학습팀';
    const effectiveOwner = deptInfo.ownerText || effectiveDept;
    const effectiveTeacher = teacherName || '';

    const noteParts = [];
    if (recurrenceNote) noteParts.push(recurrenceNote);
    if (timeNote) noteParts.push(`실제시간 ${timeNote}`);
    if (extraNote) noteParts.push(extraNote);
    const note = noteParts.join(' · ');

    if (dates.length > 0) {
      for (const dt of dates) {
        results.push({
          kind: 'dated',
          dateIso: dt.iso,
          dateLabel: dt.label,
          weekId: dt.weekId,
          dayId: dt.dayId,
          hours,
          room,
          teamId: matchedTeam.teamId,
          teamName: title,
          lessonName: title,
          teacherName: effectiveTeacher,
          department: effectiveDept,
          sheetColor,
          sheetOwner: effectiveOwner,
          note: note ? `${dt.label} · ${note}` : dt.label,
          strikethrough: !!strikethrough,
          isDeptBlock: false,
        });
      }
    } else if (WEEKDAY_IDS.includes(dayId)) {
      results.push({
        kind: 'common',
        dayId,
        hours,
        room,
        teamId: matchedTeam.teamId,
        teamName: title,
        lessonName: title,
        teacherName: effectiveTeacher,
        department: effectiveDept,
        sheetColor,
        sheetOwner: effectiveOwner,
        note,
        strikethrough: !!strikethrough,
        isDeptBlock: false,
      });
    } else {
      results.push({
        kind: 'weekend_regular',
        dayId,
        hours,
        room,
        teamId: matchedTeam.teamId,
        teamName: title,
        lessonName: title,
        teacherName: effectiveTeacher,
        department: effectiveDept,
        sheetColor,
        sheetOwner: effectiveOwner,
        note: isWeeklyExplicit ? (note ? `매주 · ${note}` : '매주') : note,
        strikethrough: !!strikethrough,
        isDeptBlock: false,
      });
    }
  }

  return results;
}

/**
 * 전체 시트 2D 행렬(병합 확장 완료된 values / backgrounds / fontLines)을 파싱한다.
 * 반환:
 *  - commonSchedules: 월~금 공통 고정일정 (연속 시간대 startHour~endHour로 병합됨)
 *  - datedReservations: 날짜가 명시된 예약 목록 (weekId, dayId, hour, key 포함)
 *  - weekendRegular: 토/일 날짜 미지정 정기 일정
 *  - deptManagedSlots: 텍스트는 비어있으나 바탕색이 지정된 부서 관리 실 슬롯
 *  - colorSummary: 시트에서 발견된 바탕색별 통계
 */
export function parseSheetMatrix({ sheetName, values, backgrounds = [], fontLines = [], colorMap = null, onSlot = null, onEntry = null, preserveOverlaps = false }) {
  const { year: baseYear, month: baseMonth } = parseTabYearMonth(sheetName);

  const rawCommonBySlot = new Map();       // `${dayId}|${room}|${hour}` -> item
  const datedMap = new Map();              // `${weekId}|${dayId}|${hour}|${room}|${title}` -> item
  const rawWeekendBySlot = new Map();      // `${dayId}|${room}|${hour}` -> item
  const deptSlotMap = new Map();           // `${dayId}|${room}|${hour}` -> item
  const colorCounts = new Map();           // hex -> { hex, count, rooms: Set, deptInfo }

  let currentDayId = '';
  let roomsByCol = {};

  for (let r = 0; r < values.length; r++) {
    const row = values[r] || [];
    const rowStr = row.map(x => String(x || '')).join(' ');

    // 요일 섹션 헤더 감지 ("2026년 11월 월요일" 등)
    if (/요일/.test(rowStr) && (/\d{4}\s*년/.test(rowStr) || /\d{1,2}\s*월/.test(rowStr))) {
      currentDayId = '';
      for (const [k, id] of Object.entries(DAY_NAME_TO_ID)) {
        if (k.endsWith('요일') && rowStr.includes(k)) {
          currentDayId = id;
          break;
        }
      }
      // 이어지는 4행 내에서 방 헤더 찾기
      roomsByCol = {};
      for (let hr = r + 1; hr < Math.min(r + 5, values.length); hr++) {
        const hRow = values[hr] || [];
        if (normalizeHourSlot(hRow[0])) break;
        const found = {};
        let hitCount = 0;
        for (let c = 1; c < hRow.length; c++) {
          const rn = normalizeRoomName(hRow[c]);
          if (rn) { found[c] = rn; hitCount++; }
        }
        if (hitCount >= 3) roomsByCol = found;
      }
      continue;
    }

    if (!currentDayId) continue;
    const hourSlot = normalizeHourSlot(row[0]);
    if (!hourSlot) continue;

    for (const [colKey, room] of Object.entries(roomsByCol)) {
      const c = Number(colKey);
      const cellText = String(row[c] || '').trim();
      const rawBg = (backgrounds[r] && backgrounds[r][c]) || '';
      const sheetColor = normalizeHexColor(rawBg);
      const isStrike = Boolean(fontLines[r] && fontLines[r][c] === 'line-through');
      const deptInfo = resolveDepartmentByColor(sheetColor, room, colorMap);

      // The v2 editor can show the same inferred fields before publishing.
      onSlot?.(c, r, { dayId: currentDayId, room, hour: hourSlot, department: deptInfo.dept });
      if (sheetColor) {
        if (!colorCounts.has(sheetColor)) {
          colorCounts.set(sheetColor, { hex: sheetColor, count: 0, rooms: new Set(), deptInfo });
        }
        const st = colorCounts.get(sheetColor);
        st.count++;
        st.rooms.add(room);
      }

      if (!cellText || /^[\-ㅡ_=]+$/.test(cellText)) {
        // 빈 셀이지만 바탕색이 지정되어 있으면 '특정 부서가 관리하는 실' 슬롯으로 기록
        if (sheetColor && deptInfo.dept) {
          const dk = `${currentDayId}|${room}|${hourSlot}`;
          if (!deptSlotMap.has(dk)) {
            deptSlotMap.set(dk, {
              kind: 'dept_managed',
              dayId: currentDayId,
              hour: hourSlot,
              room,
              teamId: 'external',
              teamName: `${deptInfo.dept} 관리`,
              lessonName: `${deptInfo.dept} 관리`,
              teacherName: deptInfo.manager || deptInfo.dept,
              department: deptInfo.dept,
              sheetColor,
              sheetOwner: deptInfo.ownerText,
              note: `스프레드시트 바탕색(${sheetColor}) 지정 관리 실`,
              strikethrough: false,
              isDeptBlock: true,
            });
          }
        }
        continue;
      }

      const items = parseCellContentAdvanced(cellText, {
        baseYear,
        baseMonth,
        dayId: currentDayId,
        fallbackHours: [hourSlot],
        room,
        sheetColor,
        deptInfo,
        strikethrough: isStrike,
      });

      for (const item of items) {
        // The editor needs every matching activity before the legacy slot maps de-duplicate.
        onEntry?.(c, r, item);
        const identity = preserveOverlaps ? JSON.stringify([item.teamName, item.teacherName, item.strikethrough, item.sheetColor]) : '';
        if (item.kind === 'dated') {
          for (const h of item.hours) {
            const dk = `${item.weekId}|${item.dayId}|${h}|${item.room}|${item.teamName}` + identity;
            if (!datedMap.has(dk)) {
              datedMap.set(dk, {
                ...item,
                hour: h,
                key: `${h}-${item.room}`.replace(/\//g, '_'),
              });
            }
          }
        } else if (item.kind === 'common') {
          for (const h of item.hours) {
            const ck = `${item.dayId}|${item.room}|${h}` + identity;
            if (!rawCommonBySlot.has(ck)) {
              rawCommonBySlot.set(ck, { ...item, hour: h });
            }
          }
        } else if (item.kind === 'weekend_regular') {
          for (const h of item.hours) {
            const wk = `${item.dayId}|${item.room}|${h}` + identity;
            if (!rawWeekendBySlot.has(wk)) {
              rawWeekendBySlot.set(wk, { ...item, hour: h });
            }
          }
        }
      }
    }
  }

  // 같은 슬롯에 실제 일정이 있으면 빈 바탕색 슬롯은 제거
  for (const rows of [rawCommonBySlot, rawWeekendBySlot])
    for (const { dayId, room, hour } of rows.values()) deptSlotMap.delete(dayId + '|' + room + '|' + hour);

  // 연속 시간대 병합 헬퍼 (fixed_schedules 용 startHour ~ endHour)
  const mergeSlotList = (slotMap) => {
    const byGroup = new Map();
    for (const item of slotMap.values()) {
      const gk = preserveOverlaps
        ? JSON.stringify([item.dayId, item.room, item.teamName, item.teacherName, item.strikethrough, item.sheetColor])
        : item.dayId + '|' + item.room;
      if (!byGroup.has(gk)) byGroup.set(gk, []);
      byGroup.get(gk).push(item);
    }
    const merged = [];
    for (const list of byGroup.values()) {
      list.sort((a, b) => HOURS.indexOf(a.hour) - HOURS.indexOf(b.hour));
      let cur = null;
      for (const item of list) {
        const hi = HOURS.indexOf(item.hour);
        if (hi < 0) continue;
        const endH = hi + 1 < HOURS.length ? HOURS[hi + 1] : '22:00';
        const same = cur
          && cur.endHour === item.hour
          && cur.teamName === item.teamName
          && cur.teacherName === item.teacherName
          && cur.sheetColor === item.sheetColor
          && cur.strikethrough === item.strikethrough
          && cur.isDeptBlock === item.isDeptBlock;
        if (same) {
          cur.endHour = endH;
          cur.hours.push(item.hour);
        } else {
          if (cur) merged.push(cur);
          cur = {
            ...item,
            startHour: item.hour,
            endHour: endH,
            hours: [item.hour],
          };
        }
      }
      if (cur) merged.push(cur);
    }
    return merged;
  };

  const commonSchedules = mergeSlotList(rawCommonBySlot);
  const weekendRegular = mergeSlotList(rawWeekendBySlot);
  const deptManagedSlots = mergeSlotList(deptSlotMap);
  const datedReservations = Array.from(datedMap.values()).sort((a, b) =>
    a.dateIso.localeCompare(b.dateIso) || a.hour.localeCompare(b.hour) || a.room.localeCompare(b.room)
  );

  const colorSummary = Array.from(colorCounts.values())
    .map(c => ({
      hex: c.hex,
      count: c.count,
      rooms: Array.from(c.rooms).sort(),
      dept: c.deptInfo.dept,
      manager: c.deptInfo.manager,
      label: c.deptInfo.label,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    sheetName,
    baseYear,
    baseMonth,
    commonSchedules,
    datedReservations,
    weekendRegular,
    deptManagedSlots,
    colorSummary,
  };
}
