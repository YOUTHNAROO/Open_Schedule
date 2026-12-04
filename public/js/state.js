import { DEFAULT_TEAMS, FEATURES } from './constants.js';

function _getWeekId() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
    const week1 = new Date(d.getFullYear(), 0, 4);
    const wn = 1 + Math.round(((d - week1) / 864e5 - 3 + (week1.getDay() + 6) % 7) / 7);
    return `${d.getFullYear()}-W${String(wn).padStart(2, '0')}`;
}

const S = {
    TEAMS: [...DEFAULT_TEAMS],
    currentUser: null,
    activeDay: 'sat',
    selectedTeamId: null,
    reservations: {},
    fixedSchedules: [],
    rawReservations: {},
    unsubFixed: null,
    unsubReservations: null,
    unsubLogs: null,
    currentWeekId: _getWeekId(),
    clientIP: '알 수 없음',
    activityLogs: [],
    logFilter: 'all',
    selectedReservationContext: null,
    USERS_CACHE: [],
    unsubPresence: null,
    presenceInterval: null,
    onlineCount: 0,
    onlineUsers: [],
    unsubNotifications: null,
    unreadNotifCount: 0,
    roomBlocks: [],
    unsubRoomBlocks: null,
    // 홈페이지(웹메이커) 휴일 / 수동 휴일시간 연동
    webmakerHolidays: [],
    webmakerHolidayTimes: [],
    unsubWebmakerBlocks: null,
    // 다중 신청 대기열: S.requests[key] = [요청 객체...] (status='pending'만 담는다)
    requests: {},
    unsubRequests: null,
    // 예약 승인 on/off (부팅 시 app_settings 값으로 덮어씀. FEATURES.reservationApproval 은 기본값)
    reservationApproval: FEATURES.reservationApproval,
    // 초대코드 필수 on/off (부팅 시 app_settings 값으로 덮어씀. FEATURES.inviteCodeRequired 은 기본값)
    inviteCodeRequired: FEATURES.inviteCodeRequired,
    // 계정별 교실 즐겨찾기 (app_users.data.favoriteRooms 에 영속)
    favoriteRooms: [],
    roomFilter: 'all',      // 'all' | 'fav' — 데스크톱 시간표 열 필터
    // 모바일 간편모드
    simpleMode: false,
    simpleStep: 1,          // 1:교실 2:날짜 3:시간 4:입력(기존 예약 모달)
    simpleRoom: null,
    simpleModeExplicit: false, // 사용자가 전체보기/간편모드 토글을 명시적으로 눌렀는지 (자동 진입과 구분)
};

export default S;
