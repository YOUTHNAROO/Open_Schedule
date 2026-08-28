/**
 * 데모 초기 데이터. 새로고침할 때마다 이 상태로 되돌아간다.
 *
 * 실제 운영 DB의 행 모양(snake_case 컬럼)을 그대로 따른다 — data.js 의
 * rowToReservation/rowToTeam 등이 변환 없이 동작해야 하기 때문.
 */
import { DEFAULT_TEAMS } from '../js/constants.js';

/** 데모 체험 계정 — 로그인 없이 이 사람으로 시작한다. */
export const DEMO_USER = {
  id: 'demo-user',
  email: 'demo@youthnaroo.local',
  username: 'demo',
  display_name: '다힘/체험계정',
  name: '체험계정',
  role: 'superadmin',            // 데모에선 관리자/최고관리자 화면까지 모두 체험
  allowed_teams: DEFAULT_TEAMS.map(t => t.id),
  is_active: true,
  created_by: 'demo',
  data: { department: '', favoriteRooms: ['체육관', '상상나루'] },
};

/** state.js 와 동일한 ISO 주차 계산(현재 주를 데모 기준으로 삼는다). */
function currentWeekId() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  const week1 = new Date(d.getFullYear(), 0, 4);
  const wn = 1 + Math.round(((d - week1) / 864e5 - 3 + (week1.getDay() + 6) % 7) / 7);
  return `${d.getFullYear()}-W${String(wn).padStart(2, '0')}`;
}

const WEEK = currentWeekId();

// [시간, 교실, 활동단id, 수업명, 담당자] — state.js 기본 요일(sat)에 채운다.
const SAT = [
  ['09:00', '건강나루',      'mulyuol',   '자유수영 연습',      '김하늘'],
  ['10:00', '건강나루',      'mulyuol',   '자유수영 연습',      '김하늘'],
  ['10:00', '방송나루',      'ynbc',      '뉴스 촬영',          '박서준'],
  ['11:00', '방송나루',      'ynbc',      '뉴스 촬영',          '박서준'],
  ['11:00', '상상나루',      'mascot',    '축제 기획 회의',     '이도윤'],
  ['13:00', '콤마 스튜디오', 'dahim',     '정기 공연 연습',     '최유진'],
  ['14:00', '콤마 스튜디오', 'dahim',     '정기 공연 연습',     '최유진'],
  ['14:00', '체육관',        'halftime',  '농구 정기 훈련',     '정민재'],
  ['14:00', '나루지기',      'narujigi',  '운영위원회 정기회의', '한소은'],
  ['15:00', '체육관',        'halftime',  '농구 정기 훈련',     '정민재'],
  ['15:00', '링키',          'story',     '진로 인터뷰 준비',   '오지호'],
  ['16:00', '스튜디오M',     'ynbc-univ', '영상 편집 실습',     '윤채원'],
  ['17:00', '스튜디오M',     'ynbc-univ', '영상 편집 실습',     '윤채원'],
  ['17:00', '소리나루',      'dahim',     '보컬 파트 연습',     '강태현'],
];

function teamOf(id) { return DEFAULT_TEAMS.find(t => t.id === id); }

function reservationRows() {
  return SAT.map(([hour, room, teamId, lesson, who], i) => {
    const team = teamOf(teamId);
    return {
      id: `demo-res-${i}`,
      key: `${hour}-${room}`.replace(/\//g, '_'),
      week_id: WEEK,
      day_id: 'sat',
      hour, room,
      team_id: teamId,
      team_name: team?.name || teamId,
      user_id: `demo-member-${i}`,
      user_name: who,
      status: 'approved',
      co_team_ids: [],
      is_fixed: false,
      comments: [],
      note: '',
      lesson_name: lesson,
      memo: '',
      sheet_color: '',
      department: '',
      created_at: new Date(Date.now() - (SAT.length - i) * 3600e3).toISOString(),
    };
  });
}

function teamRows() {
  return DEFAULT_TEAMS.map(t => ({
    id: t.id,
    name: t.name,
    full_type: t.fullType,
    team_schedule: t.schedule,
    typical_rooms: t.typicalRooms || [],
    bg: t.bg, text_class: t.text, border_class: t.border,
    hex: t.hex, hex_text: t.hexText,
    leader_id: '', leader_ids: [],
    dept_config: { enabled: false, list: [], reserveByDept: false },
    created_at: new Date().toISOString(),
  }));
}

function logRows() {
  const mk = (i, type, action, who) => ({
    id: `demo-log-${i}`,
    log_type: type,
    action,
    user_id: 'demo-member-' + i,
    user_name: who,
    data: { displayName: who, userRole: 'user' },
    created_at: new Date(Date.now() - i * 900e3).toISOString(),
  });
  return [
    mk(1, '예약_생성', 'sat 17:00 소리나루', '강태현'),
    mk(2, '예약_생성', 'sat 16:00 스튜디오M', '윤채원'),
    mk(3, '예약_취소', 'sat 12:00 세미나실', '이서아'),
    mk(4, '예약_생성', 'sat 14:00 체육관', '정민재'),
    mk(5, '고정일정_추가', 'sat 09:00 건강나루', '체험계정'),
  ];
}

/** demo-db.js 가 부팅 시 1회 호출. 테이블명 → 행 배열. */
export function seedTables() {
  return {
    app_users: [DEMO_USER],
    teams: teamRows(),
    reservations: reservationRows(),
    reservation_requests: [],
    fixed_schedules: [],
    room_blocks: [],
    activity_logs: logRows(),
    app_settings: [
      { id: 'demo-s1', key: 'reservation_approval', value: { enabled: false } },
      { id: 'demo-s2', key: 'invite_code_required', value: { enabled: false } },
    ],
    invite_codes: [],
    notifications: [],
    presence: [],
  };
}
