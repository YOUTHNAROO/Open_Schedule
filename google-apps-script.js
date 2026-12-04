/**
 * 마포청소년센터 유스나루 예약 시스템 - 구글 스프레드시트 연동 Apps Script v3 (Supabase 연동)
 *
 * ✅ 주요 기능:
 * 1. 월~금 날짜 미지정 정규 일정 → 예약시스템 공통 고정일정(fixed_schedules)
 * 2. 날짜가 적힌 예약(11/21(토), 11.24.(화), 복수 날짜, 1·3주/2,4주 등) → 해당 주차(week_id) 예약(reservations)
 * 3. 하단/끝부분의 (이름) → 담당 선생님 이름(leader_name / user_name) 자동 반영
 * 4. 셀 바탕색 → 관리 부서(평생학습팀/생활체육팀/청소년종합지원팀/방과후아카데미/특화사업팀) 자동 매핑
 *    (텍스트가 비어 있어도 바탕색이 칠해진 셀은 부서 관리 실로 인식)
 * 5. 30분 2행 병합 구조(09:00~09:50 = 2행) 및 취소선(strikethrough) 지원
 *
 * ⚠️ 적용 방법:
 * 1. 연동할 스프레드시트에서 [확장 프로그램] -> [Apps Script] 진입 후 기존 코드를 지우고 전체 붙여넣기
 * 2. 아래 SUPABASE_URL, SUPABASE_ANON_KEY, SECRET_API_TOKEN 확인 (또는 스크립트 속성에 저장)
 * 3. [배포] -> [새 배포] -> 유형: 웹 앱 / 실행 사용자: 나 / 액세스 권한: 모든 사용자
 * 4. 생성된 웹 앱 URL을 유스나루 관리자 페이지(구글 시트 연동)에 등록 (탭은 기본 'AUTO 자동동기화' 유지)
 * 5. 자동동기화 트리거 1회 설치: Apps Script 상단 함수 선택에서 `setupAutoSyncTriggers` 선택 후 [실행] 1회 클릭!
 *    → 아래 3개 트리거가 자동 등록되어 월이 바뀌어도 별도 설정 없이 자동 동기화됩니다:
 *      - onSheetEdit       : 어느 'YYYY년 M월' 탭이든 수정 시 즉시 Supabase 반영
 *      - onSheetChange     : 바탕색·취소선 등 서식 변경 시 즉시 Supabase 반영
 *      - scheduledAutoSync : 매시간 당월 + 다음 월(있을 경우) 자동 동기화
 */

// 🔧 환경 설정 (스크립트 속성 우선, 없으면 아래 기본값 사용)
var DEFAULT_SUPABASE_URL = "https://cxgozixnyphebskuhyjk.supabase.co";
var DEFAULT_SUPABASE_ANON_KEY = ""; // env.js 의 SUPABASE_ANON_KEY 를 입력하거나 스크립트 속성 SUPABASE_ANON_KEY 에 저장
var SECRET_API_TOKEN = "youthnaroo_secret_token_2026";

var HOURS = ["09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00","21:00"];
var ALL_ROOMS = [
  "체육관",
  "건강나루","피아노나루","소리나루",
  "상상나루","생각나루","창의나루","세미나실","키움나루","사랑나루","나루지기","멀티미디어",
  "콤마","콤마 스튜디오",
  "링키","행복나루","동행나루",
  "신나루","빛나루",
  "미디어나루","방송나루","스튜디오M","스튜디오H"
];
var WEEKDAY_IDS = ["mon","tue","wed","thu","fri"];
var DAY_NAME_TO_ID = {
  "월요일":"mon","화요일":"tue","수요일":"wed","목요일":"thu","금요일":"fri","토요일":"sat","일요일":"sun",
  "월":"mon","화":"tue","수":"wed","목":"thu","금":"fri","토":"sat","일":"sun"
};
var DAY_INDEX_TO_ID = ["sun","mon","tue","wed","thu","fri","sat"];

var ROOM_DEPARTMENT_MAP = {
  "체육관": { dept: "생활체육팀", manager: "김동진" },
  "건강나루": { dept: "생활체육팀", manager: "김동진" },
  "신나루": { dept: "방과후아카데미", manager: "이순지" },
  "빛나루": { dept: "방과후아카데미", manager: "이순지" },
  "미디어나루": { dept: "특화사업팀", manager: "정호용" },
  "방송나루": { dept: "특화사업팀", manager: "정호용" },
  "스튜디오M": { dept: "특화사업팀", manager: "정호용" },
  "스튜디오H": { dept: "특화사업팀", manager: "정호용" },
  "나루지기": { dept: "청소년종합지원팀", manager: "김은태" },
  "멀티미디어": { dept: "청소년종합지원팀", manager: "김은태" },
  "콤마": { dept: "청소년종합지원팀", manager: "김은태" },
  "콤마 스튜디오": { dept: "청소년종합지원팀", manager: "김은태" },
  "링키": { dept: "청소년종합지원팀", manager: "김은태" },
  "행복나루": { dept: "청소년종합지원팀", manager: "김은태" },
  "동행나루": { dept: "청소년종합지원팀", manager: "김은태" },
  "피아노나루": { dept: "평생학습팀", manager: "장지혜" },
  "소리나루": { dept: "평생학습팀", manager: "장지혜" },
  "상상나루": { dept: "평생학습팀", manager: "장지혜" },
  "생각나루": { dept: "평생학습팀", manager: "장지혜" },
  "창의나루": { dept: "평생학습팀", manager: "장지혜" },
  "세미나실": { dept: "평생학습팀", manager: "장지혜" },
  "키움나루": { dept: "평생학습팀", manager: "장지혜" },
  "사랑나루": { dept: "평생학습팀", manager: "장지혜" }
};

var DEFAULT_SHEET_COLOR_MAP = {
  "#ffe6dd": { dept: "평생학습팀", manager: "장지혜", label: "평생학습팀" },
  "#fff2cc": { dept: "평생학습팀", manager: "장지혜", label: "평생학습팀 (특강·성장지원단)" },
  "#c9daf8": { dept: "평생학습팀", manager: "장지혜", label: "평생학습팀 (진로지도사)" },
  "#b6d7a8": { dept: "생활체육팀", manager: "김동진", label: "생활체육팀 (체육관)" },
  "#d9d2e9": { dept: "생활체육팀", manager: "김동진", label: "생활체육팀 (건강나루)" },
  "#f6b26b": { dept: "생활체육팀", manager: "김동진", label: "생활체육팀 (하프타임)" },
  "#0066cc": { dept: "청소년종합지원팀", manager: "김은태", label: "청소년종합지원팀 (다힘)" },
  "#cfe2f3": { dept: "청소년종합지원팀", manager: "김은태", label: "청소년종합지원팀 (청소년전용공간)" },
  "#ffb7d5": { dept: "청소년종합지원팀", manager: "김은태", label: "청소년종합지원팀 (행복동행학교)" },
  "#00ff00": { dept: "청소년종합지원팀", manager: "김은태", label: "청소년종합지원팀 (진스)" },
  "#ff00ff": { dept: "청소년종합지원팀", manager: "김은태", label: "청소년종합지원팀 (마스코트)" },
  "#ffcc00": { dept: "방과후아카데미", manager: "이순지", label: "방과후아카데미" },
  "#ffd966": { dept: "방과후아카데미", manager: "이순지", label: "방과후아카데미 (주말·특강)" },
  "#c27ba0": { dept: "방과후아카데미", manager: "이순지", label: "방과후아카데미" },
  "#ffff00": { dept: "특화사업팀", manager: "정호용", label: "특화사업팀 · 전용실" }
};

var DEPT_SHORTHAND_MAP = {
  "평생": "평생학습팀", "운영": "운영지원팀", "생체": "생활체육팀",
  "진로": "진로담당", "독서": "독서담당", "특화": "특화사업팀", "방카": "방과후아카데미"
};

var NON_TEACHER_PAREN_RE = /^(?:[월화수목금토일]|오전|오후|호리존|\d+\s*명|\d+[-~]\d+|\d{1,2}\s*시.*|\d{1,2}:\d{2}.*|\d{3,4}-\d{4}|.*(?:→|->|\d+\s*월).*)$/;
var KNOWN_STAFF_NAMES = [
  "김정담","박선주","이지원","이순지","김은태","장지혜","김동진","정호용",
  "안채영","박재민","김승한","사론","정담","호용","채영","설헌","가람","순지","쫑구"
];

function getConfig_() {
  var props = PropertiesService.getScriptProperties();
  return {
    supabaseUrl: props.getProperty("SUPABASE_URL") || DEFAULT_SUPABASE_URL,
    supabaseKey: props.getProperty("SUPABASE_ANON_KEY") || DEFAULT_SUPABASE_ANON_KEY,
    apiToken: props.getProperty("SECRET_API_TOKEN") || SECRET_API_TOKEN
  };
}

function getRemoteSheetsConfig_() {
  var cache = CacheService.getScriptCache();
  try {
    var cached = cache.get("google_sheets_config");
    if (cached) return JSON.parse(cached);
  } catch (ignored) {}
  var cfg = getConfig_();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) return {};
  try {
    var res = UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/app_settings?key=eq.google_sheets_config&select=value", {
      method: "get",
      muteHttpExceptions: true,
      headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey }
    });
    if (res.getResponseCode() === 200) {
      var rows = JSON.parse(res.getContentText());
      if (rows && rows[0] && rows[0].value) {
        try { cache.put("google_sheets_config", JSON.stringify(rows[0].value), 300); } catch (ignored) {}
        return rows[0].value;
      }
    }
  } catch (e) {}
  return {};
}

// ── 1. 웹/앱 → 시트 + 홈페이지 양방향 반영 (doPost) ─────────────────────────
function doPost(e) {
  try {
    var params = (e && e.parameter) || {};
    if (e && e.postData && e.postData.contents) {
      try {
        var parsedBody = JSON.parse(e.postData.contents);
        if (parsedBody && typeof parsedBody === "object") {
          for (var pk in parsedBody) params[pk] = parsedBody[pk];
        }
      } catch (ignored) {}
    }

    var action = params.action || "";

    // 홈페이지(웹메이커) 양방향 CRUD / 동기화 라우팅
    if (action.indexOf("webmaker") === 0) {
      return jsonOut_(handleWebmakerAction_(action, params));
    }

    var sheetResult = writeBookingToSheet_(params);

    // 예약시스템에서 소리나루/콤마 스튜디오/건강나루 예약·취소 시 홈페이지 휴일시간도 즉시 연동 차단/해제
    if ((action === "reserve" || action === "cancel") && params.room && params.dateISO) {
      try {
        syncPlatformSlotToWebmaker_(action, params);
      } catch (wmErr) {
        sheetResult.webmakerWarning = wmErr.toString();
      }
    }

    return jsonOut_(sheetResult);
  } catch (err) {
    return jsonOut_({ status: "error", message: err.toString() });
  }
}

function writeBookingToSheet_(params) {
    var action = params.action; // 'reserve' | 'cancel'
    var day = params.day;       // '월요일' ~ '일요일'
    var time = params.time;     // '09:00' 또는 '09:00~09:50'
    var room = params.room;
    var teamName = params.teamName || "";
    var leaderName = params.leaderName || params.userName || "";
    var dateStr = params.dateStr || "";
    var note = params.note || "";

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var reqTab = params.activeTabName || "";
    if (!reqTab || reqTab === "AUTO") {
      var remoteCfg = getRemoteSheetsConfig_();
      reqTab = remoteCfg.activeTabName || "AUTO";
    }
    var sheet = resolveTargetSheet_(ss, reqTab);
    if (!sheet) {
      return { status: "error", message: "연동할 월 시트('" + reqTab + "')를 찾을 수 없습니다." };
    }
    var activeTabName = sheet.getName();

    // 전체 시트를 읽지 않고 A~B열(요일·시간)과 해당 요일 헤더 4행만 읽어 5배 이상 고속화
    var lastRow = sheet.getLastRow();
    var lastCol = Math.min(sheet.getLastColumn(), 26);
    var abCols = sheet.getRange(1, 1, lastRow, 2).getValues();

    var dayBounds = findDaySectionFast_(abCols, day);
    if (dayBounds.startRow === -1) {
      return { status: "error", message: "요일 '" + day + "' 섹션을 찾을 수 없습니다." };
    }
    var headerRowsCount = Math.min(5, lastRow - dayBounds.startRow + 1);
    var headerGrid = sheet.getRange(dayBounds.startRow, 1, headerRowsCount, lastCol).getValues();
    var roomCol = findRoomColFast_(headerGrid, room);
    if (roomCol === -1) {
      return { status: "error", message: "공간 '" + room + "' 열을 찾을 수 없습니다." };
    }
    var targetHour = normalizeHourSlot_(time);
    var targetRow = findTimeRowFast_(abCols, dayBounds.startRow, dayBounds.endRow, targetHour);
    if (targetRow === -1) {
      return { status: "error", message: "시간대 '" + time + "' 행을 찾을 수 없습니다." };
    }

    // 연속 시간대의 시작~끝 행 계산 (1시간 = 2행 격자 기준)
    var startNum = targetHour ? parseInt(targetHour.split(":")[0], 10) : NaN;
    var endNum = params.endHour ? parseInt(String(params.endHour).split(":")[0], 10) : (isNaN(startNum) ? NaN : Math.min(22, startNum + 1));
    var endRowForRange = getHourBlockEndRow_(abCols, dayBounds.startRow, dayBounds.endRow, startNum, endNum, targetRow);
    var spanRows = Math.max(1, endRowForRange - targetRow + 1);
    var isMultiHour = (!isNaN(startNum) && !isNaN(endNum) && (endNum - startNum) > 1);

    // 병합 셀 확인: 세로 병합은 좌상단 기준, 가로 병합(예: 신나루+빛나루, 스튜디오M+H)은 교실명 자동 명시
    var cell = sheet.getRange(targetRow, roomCol);
    var isHorizontalMerge = false;
    if (cell.isPartOfMerge()) {
      var mRanges = cell.getMergedRanges();
      if (mRanges && mRanges.length > 0) {
        if (mRanges[0].getNumColumns() > 1) isHorizontalMerge = true;
        cell = mRanges[0].getCell(1, 1);
      }
    }

    var timeRangeText = params.timeRange || ((!isNaN(startNum) && !isNaN(endNum) && endNum > startNum) ? (startNum + "~" + endNum + "시") : "");

    var cleanLeader = String(leaderName || "").trim();
    if (cleanLeader.indexOf("/") !== -1) cleanLeader = cleanLeader.split("/").pop().trim();
    if (cleanLeader === "외부예약" || cleanLeader === "고정 일정" || cleanLeader === "구글 시트") cleanLeader = "";

    var titleForSheet = teamName;
    if (isHorizontalMerge && room && titleForSheet.indexOf(room) === -1) {
      titleForSheet = titleForSheet + " " + room;
    }

    var entryLines = [];
    if (dateStr) entryLines.push(dateStr);
    if (titleForSheet) entryLines.push(titleForSheet);
    if (note && note !== teamName) entryLines.push(note);
    if (timeRangeText) entryLines.push(timeRangeText);
    if (cleanLeader) entryLines.push("(" + cleanLeader + ")");
    var entryText = entryLines.join("\n");

    var mergedVertically = false;
    if (action === "reserve") {
      // 연속 시간대 예약 시: 범위 내 모든 셀이 비어 있거나 동일(날짜+팀) 예약만 있는 경우 안전하게 세로 병합!
      if (isMultiHour && !isHorizontalMerge && spanRows > 2) {
        var spanRange = sheet.getRange(targetRow, roomCol, spanRows, 1);
        if (canSafelyMergeVertical_(spanRange, targetRow, endRowForRange, roomCol, dateStr, teamName)) {
          spanRange.breakApart();
          spanRange.clearContent();
          spanRange.merge();
          spanRange.setVerticalAlignment("middle").setHorizontalAlignment("center").setWrap(true);
          spanRange.getCell(1, 1).setValue(entryText);
          mergedVertically = true;
        }
      }
      if (!mergedVertically) {
        var existing = String(cell.getValue() || "").trim();
        var mergedText = upsertDatedBlockInCell_(existing, entryText, dateStr, teamName, isHorizontalMerge ? room : "");
        cell.setValue(mergedText);
      }
    } else if (action === "cancel") {
      var removed = removeDatedBlockFromCell_(cell, dateStr, teamName, isHorizontalMerge ? room : "", abCols, dayBounds);
      if (!removed && dateStr) {
        var colHeight = dayBounds.endRow - dayBounds.startRow + 1;
        var colVals = sheet.getRange(dayBounds.startRow, roomCol, colHeight, 1).getValues();
        for (var idx = 0; idx < colVals.length; idx++) {
          var v = String(colVals[idx][0] || "");
          if (v && v.indexOf(dateStr) !== -1 && (!teamName || v.indexOf(teamName) !== -1)) {
            var scanCell = sheet.getRange(dayBounds.startRow + idx, roomCol);
            if (scanCell.isPartOfMerge()) {
              var sm = scanCell.getMergedRanges();
              if (sm && sm.length > 0) scanCell = sm[0].getCell(1, 1);
            }
            if (removeDatedBlockFromCell_(scanCell, dateStr, teamName, isHorizontalMerge ? room : "", abCols, dayBounds)) break;
          }
        }
      }
    }

    return { status: "success", tab: activeTabName, row: targetRow, col: roomCol, horizontalMerge: isHorizontalMerge, mergedVertically: mergedVertically };
}

// 시작~종료 시간의 마지막 행 계산 (각 시간 블록은 보통 2행, 다음 시간 행 직전까지)
function getHourBlockEndRow_(abCols, dayStartRow, dayEndRow, startNum, endNum, startRow) {
  if (isNaN(startNum) || isNaN(endNum) || endNum <= startNum) return startRow + 1;
  var lastHourStr = ("0" + (endNum - 1)).slice(-2) + ":00";
  var lastHourStart = findTimeRowFast_(abCols, dayStartRow, dayEndRow, lastHourStr);
  if (lastHourStart === -1) return Math.min(dayEndRow, startRow + (endNum - startNum) * 2 - 1);
  // lastHourStart 다음 시간 행 직전까지 (보통 +1행)
  var nextRow = lastHourStart + 1;
  while (nextRow <= dayEndRow && !normalizeHourSlot_(abCols[nextRow - 1] && abCols[nextRow - 1][0])) {
    nextRow++;
  }
  return Math.min(dayEndRow, nextRow - 1);
}

// 세로 병합 안전성 검증: 가로 병합 침범 금지, 범위 밖으로 뻗은 병합 금지, 다른 예약/수업 덮어쓰기 금지
function canSafelyMergeVertical_(spanRange, startRow, endRow, roomCol, dateStr, teamName) {
  var existingMerges = spanRange.getMergedRanges();
  for (var i = 0; i < existingMerges.length; i++) {
    var mr = existingMerges[i];
    if (mr.getNumColumns() > 1) return false;
    if (mr.getRow() < startRow || (mr.getRow() + mr.getNumRows() - 1) > endRow) return false;
  }
  var vals = spanRange.getValues();
  for (var r = 0; r < vals.length; r++) {
    var txt = String(vals[r][0] || "").trim();
    if (!txt) continue;
    // 자기 자신의 이전 블록(동일 날짜+팀명)만 들어 있는 경우만 확장 병합 허용
    var blocks = txt.split(/\n\s*\n+/).map(function(s) { return s.trim(); }).filter(Boolean);
    for (var bi = 0; bi < blocks.length; bi++) {
      var b = blocks[bi];
      var isSelf = dateStr && teamName && (b.indexOf(dateStr) !== -1) && (b.indexOf(teamName) !== -1);
      if (!isSelf) return false;
    }
  }
  return true;
}

function findDaySectionFast_(abCols, dayText) {
  for (var i = 0; i < abCols.length; i++) {
    var s = String(abCols[i][0] || "") + " " + String(abCols[i][1] || "");
    if (s.indexOf(dayText) !== -1 && (s.indexOf("년") !== -1 || s.indexOf("월") !== -1)) {
      var endRow = abCols.length;
      for (var j = i + 1; j < abCols.length; j++) {
        var ns = String(abCols[j][0] || "") + " " + String(abCols[j][1] || "");
        if (ns.indexOf("요일") !== -1 && (ns.indexOf("년") !== -1 || ns.indexOf("월") !== -1)) { endRow = j; break; }
      }
      return { startRow: i + 1, endRow: endRow };
    }
  }
  return { startRow: -1, endRow: -1 };
}
function findRoomColFast_(headerGrid, room) {
  var target = normalizeRoomName_(room) || String(room || "").replace(/\s+/g, "");
  for (var r = 0; r < headerGrid.length; r++) {
    for (var c = 1; c < headerGrid[r].length; c++) {
      var rn = normalizeRoomName_(headerGrid[r][c]);
      if (rn && rn === target) return c + 1;
    }
  }
  return -1;
}
function findTimeRowFast_(abCols, startRow, endRow, targetHour) {
  for (var r = startRow; r <= endRow; r++) {
    if (normalizeHourSlot_(abCols[r - 1] && abCols[r - 1][0]) === targetHour) return r;
  }
  return -1;
}

function extractBlockSortKey_(block) {
  var m = String(block || "").match(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})/);
  if (!m) return -1;
  return parseInt(m[1], 10) * 100 + parseInt(m[2], 10);
}

function upsertDatedBlockInCell_(existing, newBlock, dateStr, teamName, roomGuard) {
  if (!existing) return newBlock;
  var blocks = existing.split(/\n\s*\n+/).map(function(s) { return s.trim(); }).filter(Boolean);
  var filtered = blocks.filter(function(b) {
    var sameDate = dateStr ? (b.indexOf(dateStr) !== -1) : false;
    var sameTeam = teamName ? (b.indexOf(teamName) !== -1) : false;
    var sameRoom = !roomGuard || (b.indexOf(roomGuard) !== -1);
    return !(sameDate && sameTeam && sameRoom);
  });
  filtered.push(newBlock);
  var nonDated = [];
  var dated = [];
  for (var i = 0; i < filtered.length; i++) {
    var sk = extractBlockSortKey_(filtered[i]);
    if (sk < 0) nonDated.push(filtered[i]);
    else dated.push({ key: sk, idx: i, text: filtered[i] });
  }
  dated.sort(function(a, b) { return (a.key - b.key) || (a.idx - b.idx); });
  var out = nonDated.concat(dated.map(function(d) { return d.text; }));
  return out.join("\n\n");
}

function removeDatedBlockFromCell_(cell, dateStr, teamName, roomGuard, abCols, dayBounds) {
  var existing = String(cell.getValue() || "").trim();
  if (!existing) return false;
  var blocks = existing.split(/\n\s*\n+/).map(function(s) { return s.trim(); }).filter(Boolean);
  var kept = [];
  var changed = false;
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    var matchTeam = teamName && b.indexOf(teamName) !== -1;
    var matchDate = !dateStr || b.indexOf(dateStr) !== -1;
    var matchRoom = !roomGuard || b.indexOf(roomGuard) !== -1;
    if (matchTeam && matchDate && matchRoom) { changed = true; continue; }
    kept.push(b);
  }
  if (changed) {
    var nextVal = kept.join("\n\n");
    cell.setValue(nextVal);
    // 셀이 완전히 비워졌고 다시간(3행 이상) 단일 열 세로 병합이었다면 원래 1시간(2행) 단위로 깔끔히 해제
    if (!nextVal && cell.isPartOfMerge()) {
      var mrs = cell.getMergedRanges();
      if (mrs && mrs.length > 0) {
        var mr = mrs[0];
        if (mr.getNumColumns() === 1 && mr.getNumRows() > 2) {
          var sh = cell.getSheet();
          var sr = mr.getRow(), nr = mr.getNumRows(), col = mr.getColumn();
          mr.breakApart();
          // 1시간 단위(2행) 기본 격자 복원
          for (var r = sr; r + 1 < sr + nr; r += 2) {
            sh.getRange(r, col, 2, 1).merge();
          }
        }
      }
    }
  }
  return changed;
}

// ── 2. 관리자 페이지 조회 (doGet) ─────────────────────────────────────────
function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = (e && e.parameter && e.parameter.action) || "";

    if (action === "getTabs") {
      var monthTabs = findMonthTabs_(ss);
      var allNames = ss.getSheets().map(function(s) { return s.getName(); });
      return jsonOut_({
        tabs: allNames,
        monthTabs: monthTabs.map(function(t) { return t.name; }),
        latestMonthTab: monthTabs.length ? monthTabs[0].name : "",
        spreadsheetId: ss.getId()
      });
    }

    if (action === "syncAllMonths") {
      var minYear = parseInt((e && e.parameter && e.parameter.minYear) || "2025", 10);
      var summary = syncAllMonths(minYear);
      return jsonOut_(summary);
    }

    if (action === "autoSync") {
      var autoSummary = scheduledAutoSync();
      return jsonOut_(autoSummary);
    }

    if (action.indexOf("webmaker") === 0) {
      return jsonOut_(handleWebmakerAction_(action, (e && e.parameter) || {}));
    }

    var remoteCfg = getRemoteSheetsConfig_();
    var reqTab = (e && e.parameter && e.parameter.activeTabName) || remoteCfg.activeTabName || "AUTO";
    var sheet = resolveTargetSheet_(ss, reqTab);
    if (!sheet) {
      return jsonOut_({ error: "시트 '" + reqTab + "'를 찾을 수 없습니다." });
    }
    var activeTabName = sheet.getName();

    var lastRow = sheet.getLastRow();
    var lastCol = Math.min(sheet.getLastColumn(), 26);
    var dataRange = sheet.getRange(1, 1, lastRow, lastCol);
    var grid = getSheetGridWithMergesOnce_(dataRange);
    var values = grid.values;
    var backgrounds = grid.backgrounds;
    var fontLines = grid.fontLines;

    // raw 모드: 관리자 페이지(sheet-parser.js)에서 사용자 색상 매핑을 실시간 반영해 미리보기할 수 있도록 원본 행렬 반환
    if (action === "raw") {
      return jsonOut_({
        sheetName: activeTabName,
        spreadsheetId: ss.getId(),
        values: values,
        backgrounds: backgrounds,
        fontLines: fontLines
      });
    }

    var parsed = parseSheetMatrixGas_(activeTabName, values, backgrounds, fontLines, remoteCfg.colorMap || null);
    parsed.spreadsheetId = ss.getId();
    return jsonOut_(parsed);
  } catch (err) {
    return jsonOut_({ error: err.toString() });
  }
}

// ── 3. 자동동기화 트리거 & 다중 월 동기화 ──────────────────────────────────
// Apps Script 편집기에서 이 함수를 딱 1회 실행하면 수정/서식/매시간 자동동기화 트리거가 자동 설치됩니다.
function setupAutoSyncTriggers() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var triggers = ScriptApp.getProjectTriggers();
  var managed = {
    onSheetEdit: true, onSheetChange: true, scheduledAutoSync: true,
    scheduledWebmakerSync: true, onEdit: true, onChange: true
  };
  for (var i = 0; i < triggers.length; i++) {
    if (managed[triggers[i].getHandlerFunction()]) {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger("onSheetEdit").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("onSheetChange").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("scheduledAutoSync").timeBased().everyHours(1).create();
  ScriptApp.newTrigger("scheduledWebmakerSync").timeBased().everyMinutes(10).create();
  Logger.log("✅ 유스나루 자동동기화 트리거 4건(onSheetEdit, onSheetChange, scheduledAutoSync 매시간, scheduledWebmakerSync 10분) 설치 완료");
}

function findMonthTabs_(ss) {
  var sheets = ss.getSheets();
  var out = [];
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName().trim();
    var m = name.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월$/);
    if (!m) continue;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10);
    out.push({
      sheet: sheets[i],
      name: name,
      year: y,
      month: mo,
      monthKey: y + "-" + ("0" + mo).slice(-2)
    });
  }
  out.sort(function(a, b) { return (b.year - a.year) || (b.month - a.month); });
  return out;
}

function resolveTargetSheet_(ss, requestedTab) {
  if (requestedTab && requestedTab !== "AUTO") {
    var exact = ss.getSheetByName(requestedTab);
    if (exact) return exact;
  }
  var curName = getCurrentMonthTabName_();
  var cur = ss.getSheetByName(curName);
  if (cur) return cur;
  var tabs = findMonthTabs_(ss);
  return tabs.length ? tabs[0].sheet : null;
}

// 어느 'YYYY년 M월' 탭이든 수정되면 해당 월만 즉시 Supabase 자동 동기화 (LockService로 연속 편집 충돌 방지)
function onSheetEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  if (!isMonthTabName_(sheet.getName())) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var tabs = findMonthTabs_(ss);
    var isLatest = tabs.length > 0 && tabs[0].name === sheet.getName().trim();
    syncSingleMonthSheetToSupabase_(sheet, isLatest);
  } finally {
    lock.releaseLock();
  }
}

function onSheetChange(e) {
  if (!e) return;
  if (e.changeType !== "FORMAT" && e.changeType !== "EDIT" && e.changeType !== "INSERT_ROW" && e.changeType !== "REMOVE_ROW" && e.changeType !== "INSERT_GRID") return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getActiveSheet();
  if (!isMonthTabName_(sheet.getName())) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var tabs = findMonthTabs_(ss);
    var isLatest = tabs.length > 0 && tabs[0].name === sheet.getName().trim();
    syncSingleMonthSheetToSupabase_(sheet, isLatest);
  } finally {
    lock.releaseLock();
  }
}

// 매시간 자동 실행: 당월 + 다음 달(있으면) + 최신 월을 별도 수동 설정 없이 자동 동기화
function scheduledAutoSync() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabs = findMonthTabs_(ss);
  if (!tabs.length) return { ok: false, message: "월별 탭이 없습니다." };

  var now = new Date();
  var curY = now.getFullYear(), curM = now.getMonth() + 1;
  var nextDt = new Date(curY, curM, 1);
  var nextKey = nextDt.getFullYear() + "-" + ("0" + (nextDt.getMonth() + 1)).slice(-2);
  var curKey = curY + "-" + ("0" + curM).slice(-2);
  var latestKey = tabs[0].monthKey;

  var synced = [];
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    if (t.monthKey === curKey || t.monthKey === nextKey || t.monthKey === latestKey) {
      var res = syncSingleMonthSheetToSupabase_(t.sheet, t.monthKey === latestKey);
      synced.push(res);
    }
  }
  return { ok: true, mode: "scheduledAutoSync", synced: synced };
}

// 이전 월 전체 일괄 동기화 (기본: 2025년 1월 ~ 최신 월)
function syncAllMonths(minYear) {
  minYear = minYear || 2025;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabs = findMonthTabs_(ss).filter(function(t) { return t.year >= minYear; });
  // 오래된 월 -> 최신 월 순으로 반영 (최신 월이 fixed_schedules 갱신)
  tabs.reverse();
  var synced = [];
  for (var i = 0; i < tabs.length; i++) {
    var isLatest = (i === tabs.length - 1);
    synced.push(syncSingleMonthSheetToSupabase_(tabs[i].sheet, isLatest));
  }
  return { ok: true, count: synced.length, synced: synced };
}

// 구 트리거 이름 호환
function onEdit(e) { onSheetEdit(e); }
function onChange(e) { onSheetChange(e); }

function isMonthTabName_(name) {
  return /^\d{4}\s*년\s*\d{1,2}\s*월$/.test(String(name || "").trim());
}

function syncSingleMonthSheetToSupabase_(sheet, isLatestMonth) {
  var cfg = getConfig_();
  if (!cfg.supabaseUrl || !cfg.supabaseKey || !sheet) return { skipped: true };
  var remoteCfg = getRemoteSheetsConfig_();
  var tabName = sheet.getName().trim();
  var ym = parseTabYearMonth_(tabName);
  var monthKey = ym.year + "-" + ("0" + ym.month).slice(-2);

  var lastRow = sheet.getLastRow();
  var lastCol = Math.min(sheet.getLastColumn(), 26);
  if (lastRow < 6 || lastCol < 2) return { tab: tabName, skipped: true };

  var dataRange = sheet.getRange(1, 1, lastRow, lastCol);
  // getMergedRanges() 를 3번 호출하지 않고 1회로 통합 → 3배 이상 고속화
  var grid = getSheetGridWithMergesOnce_(dataRange);
  var parsed = parseSheetMatrixGas_(tabName, grid.values, grid.backgrounds, grid.fontLines, remoteCfg.colorMap || null);

  var headers = {
    apikey: cfg.supabaseKey,
    Authorization: "Bearer " + cfg.supabaseKey,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal"
  };

  // 1) 월별 정규 시간표 스냅샷을 app_settings['sheet_month_YYYY-MM'] 에 저장 (이전 월 포함 모든 월 정확히 표시)
  var combined = parsed.commonSchedules.concat(parsed.weekendRegular).concat(parsed.deptManagedSlots);
  var monthSchedules = [];
  for (var i = 0; i < combined.length; i++) {
    var f = combined[i];
    monthSchedules.push({
      id: "sheet-" + monthKey + "-" + f.dayId + "-" + f.room + "-" + f.startHour + "-" + f.endHour,
      day: f.dayId,
      teamId: f.teamId || "external",
      teamName: f.teamName,
      teamKey: f.teamId === "external" ? ("sheet:" + f.teamName) : f.teamId,
      room: f.room,
      startHour: f.startHour,
      endHour: f.endHour,
      note: f.note || "",
      createdBy: "구글 시트(" + tabName + ")",
      leaderName: f.teacherName || "",
      userName: f.teacherName || "",
      sheetColor: f.sheetColor || "",
      sheetOwner: f.sheetOwner || "",
      department: f.department || "",
      strikethrough: !!f.strikethrough,
      isDeptBlock: !!f.isDeptBlock,
      source: "google_sheets"
    });
  }
  UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/app_settings?on_conflict=key", {
    method: "post",
    muteHttpExceptions: true,
    headers: headers,
    payload: JSON.stringify([{
      key: "sheet_month_" + monthKey,
      value: { sheetName: tabName, monthKey: monthKey, schedules: monthSchedules, updatedAt: new Date().toISOString() },
      updated_at: new Date().toISOString(),
      updated_by: "google_sheets_auto"
    }])
  });

  // 2) 최신 월인 경우 fixed_schedules(sheet-common-*) 도 함께 갱신 (단일 500청크 전송)
  if (isLatestMonth) {
    UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/fixed_schedules?id=like.sheet-common-*", {
      method: "delete", muteHttpExceptions: true, headers: headers
    });
    var fixedRows = [];
    for (var fi = 0; fi < combined.length; fi++) {
      var cf = combined[fi];
      fixedRows.push({
        id: ("sheet-common-" + cf.dayId + "-" + cf.room + "-" + cf.startHour + "-" + cf.endHour).replace(/\//g, "_"),
        day: cf.dayId,
        team_id: cf.teamId || "external",
        team_name: cf.teamName,
        room: cf.room,
        start_hour: cf.startHour,
        end_hour: cf.endHour,
        data: {
          note: cf.note || "",
          createdBy: "구글 시트(" + tabName + ")",
          leaderName: cf.teacherName || "",
          userName: cf.teacherName || "",
          sheetColor: cf.sheetColor || "",
          sheetOwner: cf.sheetOwner || "",
          department: cf.department || "",
          strikethrough: !!cf.strikethrough,
          isDeptBlock: !!cf.isDeptBlock,
          source: "google_sheets",
          teamKey: cf.teamId === "external" ? ("sheet:" + cf.teamName) : cf.teamId
        }
      });
    }
    postInChunks_(cfg.supabaseUrl + "/rest/v1/fixed_schedules?on_conflict=id", headers, fixedRows, 500);
  }

  // 3) 날짜 지정 예약 → week_id=in.(...) 단일 HTTP GET으로 수동 예약 보호 조회 후 일괄 업서트 (기존 N회 루프 제거!)
  var weekList = [];
  var weekSeen = {};
  for (var wi = 0; wi < parsed.datedReservations.length; wi++) {
    var w = parsed.datedReservations[wi].weekId;
    if (!weekSeen[w]) { weekSeen[w] = true; weekList.push(w); }
  }
  var protectedSlots = {};
  if (weekList.length > 0) {
    try {
      var chk = UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/reservations?week_id=in.(" + weekList.join(",") + ")&user_id=neq.google_sheets&select=week_id,day_id,key&limit=1000", {
        method: "get", muteHttpExceptions: true, headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey }
      });
      if (chk.getResponseCode() === 200) {
        var existingRows = JSON.parse(chk.getContentText()) || [];
        for (var ei = 0; ei < existingRows.length; ei++) {
          protectedSlots[existingRows[ei].week_id + "|" + existingRows[ei].day_id + "|" + existingRows[ei].key] = true;
        }
      }
    } catch (ignored) {}
  }

  var dedup = {};
  var resRows = [];
  for (var j = 0; j < parsed.datedReservations.length; j++) {
    var d = parsed.datedReservations[j];
    var sk = d.weekId + "|" + d.dayId + "|" + d.key;
    if (protectedSlots[sk] || dedup[sk]) continue;
    dedup[sk] = true;
    resRows.push({
      key: d.key,
      week_id: d.weekId,
      day_id: d.dayId,
      team_id: d.teamId || "external",
      team_name: d.teamName,
      team_key: d.teamId === "external" ? ("sheet:" + d.teamName) : d.teamId,
      user_id: "google_sheets",
      user_name: d.teacherName || d.department || "구글 시트",
      leader_name: d.teacherName || "",
      applicant_name: d.sheetOwner || ("구글 시트(" + tabName + ")"),
      room: d.room,
      hour: d.hour,
      status: "approved",
      is_fixed: false,
      note: d.note || "",
      lesson_name: d.teamName,
      memo: "",
      sheet_color: d.sheetColor || "",
      sheet_owner: d.sheetOwner || "",
      department: d.department || "",
      dept_mode: "team",
      updated_by: "google_sheets_auto"
    });
  }
  postInChunks_(cfg.supabaseUrl + "/rest/v1/reservations?on_conflict=week_id,day_id,key", headers, resRows, 500);

  return { tab: tabName, monthKey: monthKey, monthSchedules: monthSchedules.length, datedReservations: resRows.length, isLatestMonth: isLatestMonth };
}

// getMergedRanges() 단 1회 호출로 values / backgrounds / fontLines 동시 병합 확장
function getSheetGridWithMergesOnce_(dataRange) {
  var values = dataRange.getValues();
  var bgs = dataRange.getBackgrounds();
  var fls = dataRange.getFontLines();
  var merged = dataRange.getMergedRanges();
  for (var k = 0; k < merged.length; k++) {
    var m = merged[k], sr = m.getRow(), sc = m.getColumn(), nr = m.getNumRows(), nc = m.getNumColumns();
    if (sr - 1 >= values.length || sc - 1 >= values[sr - 1].length) continue;
    var val = values[sr - 1][sc - 1];
    var col = bgs[sr - 1][sc - 1];
    var fl = fls[sr - 1][sc - 1];
    for (var r = sr; r < sr + nr; r++) {
      if (r - 1 >= values.length) continue;
      for (var c = sc; c < sc + nc; c++) {
        if (c - 1 >= values[r - 1].length) continue;
        if (val !== undefined && val !== null && val !== "") values[r - 1][c - 1] = val;
        bgs[r - 1][c - 1] = col;
        fls[r - 1][c - 1] = fl;
      }
    }
  }
  return { values: values, backgrounds: bgs, fontLines: fls };
}

function postInChunks_(url, headers, rows, chunkSize) {
  for (var i = 0; i < rows.length; i += chunkSize) {
    var slice = rows.slice(i, i + chunkSize);
    UrlFetchApp.fetch(url, {
      method: "post",
      muteHttpExceptions: true,
      headers: headers,
      payload: JSON.stringify(slice)
    });
  }
}

// ── 4. 파서 엔진 (public/js/sheet-parser.js 와 동일 규칙) ───────────────────
function parseSheetMatrixGas_(sheetName, values, backgrounds, fontLines, customColorMap) {
  var ym = parseTabYearMonth_(sheetName);
  var rawCommon = {};
  var datedMap = {};
  var rawWeekend = {};
  var deptSlotMap = {};
  var colorCounts = {};

  var currentDayId = "";
  var roomsByCol = {};

  for (var r = 0; r < values.length; r++) {
    var row = values[r] || [];
    var rowStr = row.join(" ");

    if (rowStr.indexOf("요일") !== -1 && (/\d{4}\s*년/.test(rowStr) || /\d{1,2}\s*월/.test(rowStr))) {
      currentDayId = "";
      var dayKeys = ["월요일","화요일","수요일","목요일","금요일","토요일","일요일"];
      for (var di = 0; di < dayKeys.length; di++) {
        if (rowStr.indexOf(dayKeys[di]) !== -1) { currentDayId = DAY_NAME_TO_ID[dayKeys[di]]; break; }
      }
      roomsByCol = {};
      for (var hr = r + 1; hr < Math.min(r + 5, values.length); hr++) {
        var hRow = values[hr] || [];
        if (normalizeHourSlot_(hRow[0])) break;
        var found = {};
        var hits = 0;
        for (var hc = 1; hc < hRow.length; hc++) {
          var rn = normalizeRoomName_(hRow[hc]);
          if (rn) { found[hc] = rn; hits++; }
        }
        if (hits >= 3) roomsByCol = found;
      }
      continue;
    }

    if (!currentDayId) continue;
    var hourSlot = normalizeHourSlot_(row[0]);
    if (!hourSlot) continue;

    for (var colKey in roomsByCol) {
      var c = Number(colKey);
      var room = roomsByCol[colKey];
      var cellText = String(row[c] || "").trim();
      var sheetColor = normalizeHexColor_(backgrounds[r] && backgrounds[r][c]);
      var isStrike = !!(fontLines[r] && fontLines[r][c] === "line-through");
      var deptInfo = resolveDepartmentByColor_(sheetColor, room, customColorMap);

      if (sheetColor) {
        if (!colorCounts[sheetColor]) {
          colorCounts[sheetColor] = { hex: sheetColor, count: 0, rooms: {}, dept: deptInfo.dept, manager: deptInfo.manager, label: deptInfo.label };
        }
        colorCounts[sheetColor].count++;
        colorCounts[sheetColor].rooms[room] = true;
      }

      if (!cellText || /^[\-ㅡ_=]+$/.test(cellText)) {
        if (sheetColor && deptInfo.dept) {
          var dk = currentDayId + "|" + room + "|" + hourSlot;
          if (!deptSlotMap[dk]) {
            deptSlotMap[dk] = {
              kind: "dept_managed", dayId: currentDayId, hour: hourSlot, room: room,
              teamId: "external", teamName: deptInfo.dept + " 관리", lessonName: deptInfo.dept + " 관리",
              teacherName: deptInfo.manager || deptInfo.dept, department: deptInfo.dept,
              sheetColor: sheetColor, sheetOwner: deptInfo.ownerText,
              note: "스프레드시트 바탕색(" + sheetColor + ") 지정 관리 실",
              strikethrough: false, isDeptBlock: true
            };
          }
        }
        continue;
      }

      var items = parseCellContentAdvanced_(cellText, ym.year, ym.month, currentDayId, [hourSlot], room, sheetColor, deptInfo, isStrike);
      for (var ii = 0; ii < items.length; ii++) {
        var item = items[ii];
        for (var hi = 0; hi < item.hours.length; hi++) {
          var h = item.hours[hi];
          if (item.kind === "dated") {
            var k1 = item.weekId + "|" + item.dayId + "|" + h + "|" + item.room + "|" + item.teamName;
            if (!datedMap[k1]) {
              var copy1 = shallowCopy_(item);
              copy1.hour = h;
              copy1.key = (h + "-" + item.room).replace(/\//g, "_");
              datedMap[k1] = copy1;
            }
          } else if (item.kind === "common") {
            var k2 = item.dayId + "|" + item.room + "|" + h;
            if (!rawCommon[k2]) {
              var copy2 = shallowCopy_(item);
              copy2.hour = h;
              rawCommon[k2] = copy2;
            }
          } else {
            var k3 = item.dayId + "|" + item.room + "|" + h;
            if (!rawWeekend[k3]) {
              var copy3 = shallowCopy_(item);
              copy3.hour = h;
              rawWeekend[k3] = copy3;
            }
          }
        }
      }
    }
  }

  for (var ck in rawCommon) delete deptSlotMap[ck];
  for (var wk in rawWeekend) delete deptSlotMap[wk];

  var colorSummary = [];
  for (var hx in colorCounts) {
    var cs = colorCounts[hx];
    colorSummary.push({ hex: cs.hex, count: cs.count, rooms: Object.keys(cs.rooms).sort(), dept: cs.dept, manager: cs.manager, label: cs.label });
  }
  colorSummary.sort(function(a, b) { return b.count - a.count; });

  var datedList = Object.keys(datedMap).map(function(k) { return datedMap[k]; });
  datedList.sort(function(a, b) { return (a.dateIso + a.hour + a.room).localeCompare(b.dateIso + b.hour + b.room); });

  return {
    sheetName: sheetName,
    baseYear: ym.year,
    baseMonth: ym.month,
    commonSchedules: mergeSlotMap_(rawCommon),
    datedReservations: datedList,
    weekendRegular: mergeSlotMap_(rawWeekend),
    deptManagedSlots: mergeSlotMap_(deptSlotMap),
    colorSummary: colorSummary
  };
}

function mergeSlotMap_(slotMap) {
  var byGroup = {};
  for (var k in slotMap) {
    var it = slotMap[k];
    var gk = it.dayId + "|" + it.room;
    if (!byGroup[gk]) byGroup[gk] = [];
    byGroup[gk].push(it);
  }
  var out = [];
  for (var g in byGroup) {
    var list = byGroup[g];
    list.sort(function(a, b) { return HOURS.indexOf(a.hour) - HOURS.indexOf(b.hour); });
    var cur = null;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var hi = HOURS.indexOf(item.hour);
      if (hi < 0) continue;
      var endH = hi + 1 < HOURS.length ? HOURS[hi + 1] : "22:00";
      var same = cur && cur.endHour === item.hour && cur.teamName === item.teamName &&
        cur.teacherName === item.teacherName && cur.sheetColor === item.sheetColor &&
        cur.strikethrough === item.strikethrough && cur.isDeptBlock === item.isDeptBlock;
      if (same) {
        cur.endHour = endH;
        cur.hours.push(item.hour);
      } else {
        if (cur) out.push(cur);
        cur = shallowCopy_(item);
        cur.startHour = item.hour;
        cur.endHour = endH;
        cur.hours = [item.hour];
      }
    }
    if (cur) out.push(cur);
  }
  return out;
}

function parseCellContentAdvanced_(rawText, baseYear, baseMonth, dayId, fallbackHours, room, sheetColor, deptInfo, strikethrough) {
  var text = String(rawText || "").replace(/\r/g, "").trim();
  if (!text || /^[\-ㅡ_=]+$/.test(text)) return [];
  var lineStartsDateRe = /^(?:\d{1,2}\s*[\/\.]\s*\d{1,2}(?!\s*주)|\d{1,2}\s*월\s*\d{1,2}\s*일)/;
  function isPureDateLine_(l) {
    return !l.replace(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})\.?\s*(?:\(\s*[월화수목금토일]\s*\))?,?/g, "")
      .replace(/(\d{1,2})\s*\(\s*[월화수목금토일]\s*\),?/g, "").replace(/[\s,·]+/g, "");
  }
  function splitInline_(block) {
    var lines = block.split("\n").map(function(l) { return l.trim(); }).filter(Boolean);
    if (lines.length <= 1) return [block];
    var sub = [], buf = [], hasNonDate = false, hasDate = false;
    for (var li = 0; li < lines.length; li++) {
      var ln = lines[li], sd = lineStartsDateRe.test(ln), pd = isPureDateLine_(ln);
      if (sd && buf.length > 0 && hasNonDate && (hasDate || !pd)) {
        sub.push(buf.join("\n")); buf = [ln]; hasDate = true; hasNonDate = !pd;
      } else {
        buf.push(ln); if (sd) hasDate = true; if (!pd) hasNonDate = true;
      }
    }
    if (buf.length) sub.push(buf.join("\n"));
    return sub;
  }

  var rawChunks = text.split(/\n\s*\n+/).map(function(s) { return s.trim(); }).filter(Boolean);
  var chunks = [];
  for (var i = 0; i < rawChunks.length; i++) {
    var cur = rawChunks[i];
    var stripped = cur.replace(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})\.?\s*(?:\(\s*[월화수목금토일]\s*\))?,?/g, "").replace(/\s+/g, "");
    if (!stripped && i + 1 < rawChunks.length) { rawChunks[i + 1] = cur + "\n" + rawChunks[i + 1]; continue; }
    if (/^[-·•]/.test(cur) && chunks.length > 0 && !/\d{1,2}[\/\.]\d{1,2}/.test(cur)) { chunks[chunks.length - 1] += "\n" + cur; continue; }
    var scs = splitInline_(cur);
    for (var si = 0; si < scs.length; si++) chunks.push(scs[si]);
  }
  var results = [];
  for (var ci = 0; ci < chunks.length; ci++) {
    var chunk = chunks[ci];
    // 홈페이지 연동이 시트에 기록한 블록은 구글시트 역파싱에서 제외 (중복/핑퐁 방지)
    if (chunk.indexOf("[홈페이지") !== -1) continue;
    var tt = extractTeacherAndTitle_(chunk);
    var dr = extractDatesAndRecurrence_(tt.title, baseYear, baseMonth, dayId);
    var tr = extractTimeRange_(dr.cleanedText, fallbackHours);

    // 병합 셀 안에 특정 교실명이 명시된 경우 해당 교실 열에만 반영
    var explicitRooms = [];
    for (var ri = 0; ri < ALL_ROOMS.length; ri++) {
      var rm = ALL_ROOMS[ri];
      if (rm.length >= 2 && tr.cleanedText.indexOf(rm) !== -1 && !(new RegExp("→\\s*" + rm).test(chunk))) {
        explicitRooms.push(rm);
      }
    }
    if (explicitRooms.length > 0 && explicitRooms.indexOf(room) === -1) continue;

    var title = tr.cleanedText.replace(/\(\s*[월화수목금토일]\s*\)/g, "").replace(/\(\s*\)/g, "").replace(/\s*\/\s*$/, "").replace(/^\s*\/\s*/, "").replace(/\s+/g, " ").trim();
    if (explicitRooms.length === 1 && explicitRooms[0] === room) {
      var strippedRoom = title.replace(new RegExp("\\s*" + room + "\\s*$"), "").trim();
      if (strippedRoom.length >= 2) title = strippedRoom;
    }
    if (!title) title = tt.title.replace(/\s+/g, " ").trim();
    if (!title) continue;

    var teamId = matchKnownTeamId_(title);
    var effectiveDept = tt.teacherDept || deptInfo.dept || "";
    if (title.indexOf("방과후아카데미") !== -1) effectiveDept = "방과후아카데미";
    else if (/^평생(?:\s|$|-)/.test(title)) effectiveDept = "평생학습팀";
    var effectiveOwner = deptInfo.ownerText || effectiveDept;
    var noteParts = [];
    if (dr.recurrenceNote) noteParts.push(dr.recurrenceNote);
    if (tr.timeNote) noteParts.push("실제시간 " + tr.timeNote);
    if (tt.note) noteParts.push(tt.note);
    var note = noteParts.join(" · ");

    if (dr.dates.length > 0) {
      for (var di = 0; di < dr.dates.length; di++) {
        var dt = dr.dates[di];
        results.push({
          kind: "dated", dateIso: dt.iso, dateLabel: dt.label, weekId: dt.weekId, dayId: dt.dayId,
          hours: tr.hours, room: room, teamId: teamId, teamName: title, lessonName: title,
          teacherName: tt.teacherName || "", department: effectiveDept, sheetColor: sheetColor,
          sheetOwner: effectiveOwner, note: note ? (dt.label + " · " + note) : dt.label,
          strikethrough: !!strikethrough, isDeptBlock: false
        });
      }
    } else if (WEEKDAY_IDS.indexOf(dayId) !== -1) {
      results.push({
        kind: "common", dayId: dayId, hours: tr.hours, room: room, teamId: teamId, teamName: title,
        lessonName: title, teacherName: tt.teacherName || "", department: effectiveDept,
        sheetColor: sheetColor, sheetOwner: effectiveOwner, note: note,
        strikethrough: !!strikethrough, isDeptBlock: false
      });
    } else {
      results.push({
        kind: "weekend_regular", dayId: dayId, hours: tr.hours, room: room, teamId: teamId, teamName: title,
        lessonName: title, teacherName: tt.teacherName || "", department: effectiveDept,
        sheetColor: sheetColor, sheetOwner: effectiveOwner,
        note: dr.isWeeklyExplicit ? (note ? "매주 · " + note : "매주") : note,
        strikethrough: !!strikethrough, isDeptBlock: false
      });
    }
  }
  return results;
}

function extractTeacherAndTitle_(rawBlock) {
  var rawLines = String(rawBlock || "").replace(/\r/g, "").split("\n").map(function(l) { return l.trim(); }).filter(Boolean);
  var noteLines = [], bodyLines = [];
  for (var i = 0; i < rawLines.length; i++) {
    if (rawLines[i].charAt(0) === "*" || rawLines[i].charAt(0) === "※") noteLines.push(rawLines[i]);
    else bodyLines.push(rawLines[i]);
  }
  var teacherName = "", teacherDept = "";
  var subjectSkip = /^(하모니카|피아노|바이올린|드럼|기타|미술|요가|발레|탁구|농구|배드민턴)$/;

  for (var j = bodyLines.length - 1; j >= 0; j--) {
    var ms = bodyLines[j].match(/^\(\s*([^()]{1,20})\s*\)$/);
    if (ms) {
      var cand = ms[1].trim();
      if (NON_TEACHER_PAREN_RE.test(cand) || subjectSkip.test(cand)) continue;
      if (DEPT_SHORTHAND_MAP[cand]) { teacherDept = DEPT_SHORTHAND_MAP[cand]; teacherName = teacherName || teacherDept; }
      else teacherName = cand;
      bodyLines.splice(j, 1);
      break;
    }
  }
  if (!teacherName) {
    for (var k = bodyLines.length - 1; k >= 0; k--) {
      var me = bodyLines[k].match(/\(\s*([^()]{1,20})\s*\)\s*$/);
      if (me) {
        var c2 = me[1].trim();
        if (NON_TEACHER_PAREN_RE.test(c2) || subjectSkip.test(c2)) continue;
        if (DEPT_SHORTHAND_MAP[c2]) { teacherDept = DEPT_SHORTHAND_MAP[c2]; teacherName = teacherDept; }
        else teacherName = c2;
        bodyLines[k] = bodyLines[k].slice(0, me.index).trim();
        if (!bodyLines[k]) bodyLines.splice(k, 1);
        break;
      }
    }
  }
  for (var m = bodyLines.length - 1; m >= 0; m--) {
    var md = bodyLines[m].match(/^\(\s*([^()]{1,10})\s*\)$/);
    if (md && DEPT_SHORTHAND_MAP[md[1].trim()]) {
      if (!teacherDept) teacherDept = DEPT_SHORTHAND_MAP[md[1].trim()];
      if (!teacherName) teacherName = DEPT_SHORTHAND_MAP[md[1].trim()];
      bodyLines.splice(m, 1);
    }
  }
  if (!teacherName && bodyLines.length) {
    var joined = bodyLines.join("\n");
    for (var si = 0; si < KNOWN_STAFF_NAMES.length; si++) {
      var st = KNOWN_STAFF_NAMES[si];
      var sre = new RegExp("(?:^|[\\s\\n])" + st + "(?=$|[\\s\\n])");
      if (sre.test(joined)) {
        var without = joined.replace(sre, " ").replace(/[ \t]+/g, " ").trim();
        if (without && without.replace(/[\d\/\.:\-~시월일()\[\]\s]/g, "").length >= 2) {
          teacherName = st;
          bodyLines = without.split("\n").map(function(l) { return l.trim(); }).filter(Boolean);
          break;
        }
      }
    }
  }
  var cleanTitle = bodyLines.join(" ").replace(/(^|\s)방카(?=\s|$)/g, "$1방과후아카데미").replace(/\s+/g, " ").trim();
  return { title: cleanTitle, teacherName: teacherName, teacherDept: teacherDept, note: noteLines.join(" ").trim() };
}

function extractTimeRange_(text, fallbackHours) {
  var working = text, startH = null, endH = null, timeNote = "", matched = null;
  var m0 = working.match(/(\d{1,2})\s*:\s*(\d{2})\s*[~-]\s*(\d{1,2})\s*:\s*(\d{2})/);
  if (m0) {
    var h1 = parseInt(m0[1], 10), mn1 = parseInt(m0[2], 10), h2 = parseInt(m0[3], 10), mn2 = parseInt(m0[4], 10);
    if (h1 >= 7 && h1 <= 22 && h2 >= 7 && h2 <= 23) {
      startH = h1; endH = mn2 > 0 ? Math.min(22, h2 + 1) : h2; matched = m0[0];
      if (mn1 > 0 || mn2 > 0) timeNote = ("0" + h1).slice(-2) + ":" + ("0" + mn1).slice(-2) + "~" + ("0" + h2).slice(-2) + ":" + ("0" + mn2).slice(-2);
    }
  }
  if (startH === null) {
    var m1 = working.match(/(\d{1,2})\s*시?\s*[~-]\s*(\d{1,2})\s*시/);
    var m2 = m1 || working.match(/(?:^|[^\d\/\.])(\d{1,2})\s*[~-]\s*(\d{1,2})(?=$|[^\d\/\.월주명])/);
    if (m2) {
      var a = parseInt(m2[1], 10), b = parseInt(m2[2], 10);
      var fbStart = fallbackHours.length ? parseInt(fallbackHours[0], 10) : 9;
      if (a >= 1 && a <= 8 && b >= 1 && b <= 9 && fbStart >= 12) { a += 12; b += 12; }
      if (a >= 8 && a <= 21 && b > a && b <= 22) { startH = a; endH = b; matched = m2[0]; }
    }
  }
  if (startH === null) {
    var m3 = working.match(/(\d{1,2})\s*시\s*[~-](?!\s*\d)/);
    if (m3) {
      var s3 = parseInt(m3[1], 10);
      if (s3 >= 8 && s3 <= 21) {
        startH = s3;
        var fbEnd = fallbackHours.length ? parseInt(fallbackHours[fallbackHours.length - 1], 10) + 1 : Math.min(22, s3 + 2);
        endH = fbEnd > startH ? fbEnd : Math.min(22, startH + 2);
        matched = m3[0];
      }
    }
  }
  var hours = fallbackHours.slice();
  if (startH !== null && endH !== null && endH > startH) {
    hours = [];
    for (var h = Math.max(9, startH); h < Math.min(22, endH); h++) hours.push(("0" + h).slice(-2) + ":00");
    if (!hours.length) hours = fallbackHours.slice();
    if (matched) working = working.replace(matched, " ");
  }
  return { hours: hours, cleanedText: working, timeNote: timeNote };
}

function extractDatesAndRecurrence_(text, baseYear, baseMonth, fallbackDayId) {
  var working = text, dates = [], seen = {};
  var korDays = ["일","월","화","수","목","금","토"];
  function addDate(mo, da) {
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return;
    var y = baseYear;
    if (baseMonth >= 10 && mo <= 2) y = baseYear + 1;
    else if (baseMonth <= 2 && mo >= 11) y = baseYear - 1;
    var dt = new Date(y, mo - 1, da);
    if (dt.getMonth() !== mo - 1 || dt.getDate() !== da) return;
    var iso = y + "-" + ("0" + mo).slice(-2) + "-" + ("0" + da).slice(-2);
    if (!seen[iso]) {
      seen[iso] = true;
      dates.push({ iso: iso, weekId: getWeekId_(dt), dayId: DAY_INDEX_TO_ID[dt.getDay()], label: mo + "/" + da + "(" + korDays[dt.getDay()] + ")" });
    }
  }

  var rw = working.match(/(\d{1,2})\s*[\/\.]\s*(\d{1,2})\s*[~-]\s*(\d{1,2})\s*[\/\.]\s*(\d{1,2})\s*\.?\s*(?:매주\s*([월화수목금토일,\s·]+))?/);
  if (rw) {
    var m1 = parseInt(rw[1], 10), d1 = parseInt(rw[2], 10), m2 = parseInt(rw[3], 10), d2 = parseInt(rw[4], 10);
    var dls = (rw[5] || "").match(/[월화수목금토일]/g);
    var targetIds = dls ? dls.map(function(ch) { return DAY_NAME_TO_ID[ch]; }) : [fallbackDayId];
    var y2 = (baseMonth >= 10 && m2 <= 2) ? baseYear + 1 : baseYear;
    var startDt = new Date(baseYear, m1 - 1, d1), endDt = new Date(y2, m2 - 1, d2);
    if (startDt <= endDt && (endDt - startDt) <= 120 * 864e5) {
      for (var cur = new Date(startDt); cur <= endDt; cur.setDate(cur.getDate() + 1)) {
        if (targetIds.indexOf(DAY_INDEX_TO_ID[cur.getDay()]) !== -1) addDate(cur.getMonth() + 1, cur.getDate());
      }
      working = working.replace(rw[0], " ");
      return { dates: dates, cleanedText: working, isWeeklyExplicit: false, recurrenceNote: rw[0].trim() };
    }
  }

  var nw = working.match(/(?:매월\s*)?([1-5](?:\s*[,·\/]\s*[1-5])*)\s*주(?:차)?/);
  if (nw) {
    var wnums = nw[1].split(/[,·\/]/).map(function(x) { return parseInt(x.trim(), 10); });
    var tdow = DAY_INDEX_TO_ID.indexOf(fallbackDayId);
    if (tdow >= 0) {
      var occ = 0, dim = new Date(baseYear, baseMonth, 0).getDate();
      for (var dn = 1; dn <= dim; dn++) {
        var dt = new Date(baseYear, baseMonth - 1, dn);
        if (dt.getDay() === tdow) { occ++; if (wnums.indexOf(occ) !== -1) addDate(baseMonth, dn); }
      }
    }
    working = working.replace(nw[0], " ");
    return { dates: dates, cleanedText: working, isWeeklyExplicit: false, recurrenceNote: nw[0].trim() };
  }

  var korRe = /(\d{1,2})\s*월\s*(\d{1,2})(?:\s*[,·]\s*(\d{1,2}))*\s*일/g;
  var km;
  while ((km = korRe.exec(working)) !== null) {
    var kmo = parseInt(km[1], 10);
    var kdays = km[0].replace(/^\d{1,2}\s*월/, "").match(/\d{1,2}/g) || [];
    for (var ki = 0; ki < kdays.length; ki++) addDate(kmo, parseInt(kdays[ki], 10));
  }
  working = working.replace(korRe, " ");

  var lastMonth = null;
  var fdRe = /(\d{1,2})\s*[\/\.]\s*(\d{1,2})\.?\s*(?:\(\s*[월화수목금토일]\s*\))?,?/g;
  var fm;
  while ((fm = fdRe.exec(working)) !== null) {
    var mo = parseInt(fm[1], 10), da = parseInt(fm[2], 10);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) { lastMonth = mo; addDate(mo, da); }
  }
  working = working.replace(fdRe, " ");
  if (lastMonth !== null) {
    var cdRe = /(\d{1,2})\s*\(\s*[월화수목금토일]\s*\),?/g;
    var cm;
    while ((cm = cdRe.exec(working)) !== null) {
      var da2 = parseInt(cm[1], 10);
      if (da2 >= 1 && da2 <= 31) addDate(lastMonth, da2);
    }
    working = working.replace(cdRe, " ");
  }
  var isWeekly = /매주/.test(working);
  if (isWeekly) working = working.replace(/매주\s*[월화수목금토일]?/g, " ");
  return { dates: dates, cleanedText: working, isWeeklyExplicit: isWeekly, recurrenceNote: "" };
}

// ── 유틸리티 ───────────────────────────────────────────────────────────────
function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function shallowCopy_(obj) {
  var o = {}; for (var k in obj) o[k] = obj[k]; return o;
}
function getCurrentMonthTabName_() {
  var n = new Date(); return n.getFullYear() + "년 " + (n.getMonth() + 1) + "월";
}
function parseTabYearMonth_(name) {
  var m = String(name || "").match(/(\d{4})\s*년\s*(\d{1,2})\s*월/);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  var n = new Date(); return { year: n.getFullYear(), month: n.getMonth() + 1 };
}
function normalizeHexColor_(c) {
  var s = String(c || "").trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(s) || s === "#ffffff" || s === "#000000") return "";
  return s;
}
function normalizeRoomName_(raw) {
  var cleaned = String(raw || "").replace(/\r?\n/g, " ").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  var compact = cleaned.replace(/\s+/g, "");
  for (var i = 0; i < ALL_ROOMS.length; i++) {
    if (ALL_ROOMS[i].replace(/\s+/g, "") === compact) return ALL_ROOMS[i];
  }
  return "";
}
function normalizeHourSlot_(rawTime) {
  var first = String(rawTime || "").replace(/\r?\n/g, "").split(/[~-]/)[0].replace(/\s+/g, "").trim();
  var m = first.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return "";
  var hh = ("0" + parseInt(m[1], 10)).slice(-2) + ":00";
  return HOURS.indexOf(hh) !== -1 ? hh : "";
}
function resolveDepartmentByColor_(color, room, customColorMap) {
  var hex = normalizeHexColor_(color);
  if (hex === "#ffff00" && room === "나루지기" && !(customColorMap && customColorMap["#ffff00"])) {
    return { dept: "청소년종합지원팀", manager: "김은태", label: "청소년종합지원팀 (나루지기)", ownerText: "청소년종합지원팀 (김은태)" };
  }
  var hit = hex ? ((customColorMap && customColorMap[hex]) || DEFAULT_SHEET_COLOR_MAP[hex]) : null;
  if (hit) {
    if (typeof hit === "string") return { dept: hit, manager: "", label: hit, ownerText: hit };
    var d = hit.dept || hit.label || "", mg = hit.manager || "";
    return { dept: d, manager: mg, label: hit.label || d, ownerText: mg ? (d + " (" + mg + ")") : (hit.label || d) };
  }
  var byRoom = ROOM_DEPARTMENT_MAP[room];
  if (byRoom) return { dept: byRoom.dept, manager: byRoom.manager, label: byRoom.dept, ownerText: byRoom.dept + " (" + byRoom.manager + ")" };
  return { dept: "", manager: "", label: "", ownerText: "" };
}
function matchKnownTeamId_(title) {
  var s = String(title || "");
  if (/나루지기|청소년\s*운영\s*위원회/.test(s)) return "narujigi";
  if (/다힘/.test(s)) return "dahim";
  if (/진로스토리텔러|진스(?![가-힣])/.test(s)) return "story";
  if (/대학생\s*미디어|YNBC\s*대학생/i.test(s)) return "ynbc-univ";
  if (/마스코트/.test(s)) return "mascot";
  if (/물여울/.test(s)) return "mulyuol";
  if (/하프타임/.test(s)) return "halftime";
  if (/청소년방송국|YNBC/i.test(s)) return "ynbc";
  return "external";
}
function getWeekId_(date) {
  var d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  var week1 = new Date(d.getFullYear(), 0, 4);
  var wn = 1 + Math.round(((d - week1) / 864e5 - 3 + (week1.getDay() + 6) % 7) / 7);
  return d.getFullYear() + "-W" + ("0" + wn).slice(-2);
}

function findDaySection_(data, dayText) {
  for (var i = 0; i < data.length; i++) {
    var rowStr = data[i].join(" ");
    if (rowStr.indexOf(dayText) !== -1 && (rowStr.indexOf("년") !== -1 || rowStr.indexOf("월") !== -1)) {
      var endRow = data.length;
      for (var j = i + 1; j < data.length; j++) {
        var nr = data[j].join(" ");
        if (nr.indexOf("요일") !== -1 && (nr.indexOf("년") !== -1 || nr.indexOf("월") !== -1)) { endRow = j; break; }
      }
      return { startRow: i + 1, endRow: endRow };
    }
  }
  return { startRow: -1, endRow: -1 };
}
function findRoomCol_(data, startRow, room) {
  var target = normalizeRoomName_(room) || String(room || "").replace(/\s+/g, "");
  for (var r = startRow; r < Math.min(startRow + 5, data.length); r++) {
    var hRow = data[r] || [];
    for (var c = 1; c < hRow.length; c++) {
      var rn = normalizeRoomName_(hRow[c]);
      if (rn && rn === target) return c + 1;
    }
  }
  return -1;
}
function findTimeRow_(data, startRow, endRow, targetHour) {
  for (var r = startRow; r <= endRow; r++) {
    if (normalizeHourSlot_(data[r - 1] && data[r - 1][0]) === targetHour) return r;
  }
  return -1;
}

function getValuesWithMergedCells_(dataRange) {
  var data = dataRange.getValues();
  var merged = dataRange.getMergedRanges();
  for (var k = 0; k < merged.length; k++) {
    var m = merged[k], sr = m.getRow(), sc = m.getColumn(), nr = m.getNumRows(), nc = m.getNumColumns();
    if (sr - 1 >= data.length || sc - 1 >= data[sr - 1].length) continue;
    var val = data[sr - 1][sc - 1];
    if (val === undefined || val === null || val === "") continue;
    for (var r = sr; r < sr + nr; r++) {
      if (r - 1 >= data.length) continue;
      for (var c = sc; c < sc + nc; c++) {
        if (data[r - 1] && c - 1 < data[r - 1].length) data[r - 1][c - 1] = val;
      }
    }
  }
  return data;
}
function getBackgroundsWithMergedCells_(dataRange) {
  var bgs = dataRange.getBackgrounds();
  var merged = dataRange.getMergedRanges();
  for (var k = 0; k < merged.length; k++) {
    var m = merged[k], sr = m.getRow(), sc = m.getColumn(), nr = m.getNumRows(), nc = m.getNumColumns();
    if (sr - 1 >= bgs.length || sc - 1 >= bgs[sr - 1].length) continue;
    var col = bgs[sr - 1][sc - 1];
    for (var r = sr; r < sr + nr; r++) {
      if (r - 1 >= bgs.length) continue;
      for (var c = sc; c < sc + nc; c++) {
        if (bgs[r - 1] && c - 1 < bgs[r - 1].length) bgs[r - 1][c - 1] = col;
      }
    }
  }
  return bgs;
}
function getStrikethroughsWithMergedCells_(dataRange) {
  var fls = dataRange.getFontLines();
  var merged = dataRange.getMergedRanges();
  for (var k = 0; k < merged.length; k++) {
    var m = merged[k], sr = m.getRow(), sc = m.getColumn(), nr = m.getNumRows(), nc = m.getNumColumns();
    if (sr - 1 >= fls.length || sc - 1 >= fls[sr - 1].length) continue;
    var fl = fls[sr - 1][sc - 1];
    for (var r = sr; r < sr + nr; r++) {
      if (r - 1 >= fls.length) continue;
      for (var c = sc; c < sc + nc; c++) {
        if (fls[r - 1] && c - 1 < fls[r - 1].length) fls[r - 1][c - 1] = fl;
      }
    }
  }
  return fls;
}


// ============================================================================
// 6. 홈페이지(웹메이커) 4개 메뉴 양방향 연동 엔진 (v4.0)
//    - 신청내역관리(custom_reservation): 신청대기/신청완료 → Supabase + 구글시트, 신청취소 → 로그 기록 + 삭제
//    - 동아리명관리(custom_crew): 목록/추가/수정/삭제 양방향
//    - 휴일관리(custom_holiday): 목록/추가/삭제 양방향 + 예약시간표 표시
//    - 휴일시간관리(custom_holiday_time): 목록/추가/삭제 양방향 + 예약시스템 기존 예약 자동차단!
//    ※ 로그인 자격증명은 코드에 넣지 않고 Apps Script [스크립트 속성]에 저장합니다:
//      WEBMAKER_BASE_URL, WEBMAKER_ID, WEBMAKER_PW
// ============================================================================

var WEBMAKER_CAT_TO_ROOM = {
  "다힘전용(소리나루)": "소리나루",
  "다힘전용(콤마스튜디오)": "콤마 스튜디오",
  "다힘전용(건강나루)": "건강나루",
  "다힘전용": "다힘전용",
  "기타": "기타"
};

var ROOM_TO_WEBMAKER_CAT = {
  "소리나루": "다힘전용(소리나루)",
  "콤마 스튜디오": "다힘전용(콤마스튜디오)",
  "콤마스튜디오": "다힘전용(콤마스튜디오)",
  "건강나루": "다힘전용(건강나루)"
};

var WEBMAKER_ALLOWED_HOURS = ["10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00"];
var WEBMAKER_AUTO_PREFIX = "[예약됨]";
function isAutoBlockContent_(content) {
  var s = String(content || "").trim();
  return s.indexOf(WEBMAKER_AUTO_PREFIX) === 0 || s.indexOf("[자동차단]") === 0;
}

function getWebmakerConfig_() {
  var props = PropertiesService.getScriptProperties();
  return {
    baseUrl: (props.getProperty("WEBMAKER_BASE_URL") || "http://youthnaroo2605.webmaker21.kr").replace(/\/+$/, ""),
    id: props.getProperty("WEBMAKER_ID") || "",
    pw: props.getProperty("WEBMAKER_PW") || ""
  };
}

// 10분마다 실행되는 트리거 진입점
function scheduledWebmakerSync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return { ok: false, message: "이미 다른 동기화가 실행 중입니다." };
  try {
    return syncWebmakerAll_();
  } finally {
    lock.releaseLock();
  }
}

// doGet / doPost 웹메이커 액션 통합 라우터
function handleWebmakerAction_(action, params) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { status: "error", message: "다른 동기화 작업이 진행 중입니다. 잠시 후 다시 시도해주세요." };
  }
  try {
    if (action === "webmakerSync") {
      return syncWebmakerAll_();
    }
    if (action === "webmakerState") {
      var st = loadWebmakerStateFromSupabase_();
      return { status: "success", state: st };
    }
    if (action === "webmakerInspectDel") {
      var sess0 = webmakerLogin_();
      var html0 = webmakerGetText_(sess0, "/superboard/adm/custom_crew/list.php");
      return { status: "success", spec: webmakerParseDeleteSpec_(html0) };
    }

    var session = webmakerLogin_();

    if (action === "webmakerReservationStatus") {
      var wmId = String(params.wmId || "").trim();
      var nextStatus = String(params.status || "").trim();
      if (!wmId || ["신청대기","신청완료","신청취소"].indexOf(nextStatus) === -1) {
        return { status: "error", message: "유효하지 않은 예약번호 또는 신청상태입니다." };
      }
      var editUrl = "/superboard/adm/custom_reservation/write.php?txt_search=&wm=u&wm_id=" + encodeURIComponent(wmId);
      var editHtml = webmakerGetText_(session, editUrl);
      var csrf = webmakerExtractCsrf_(editHtml);
      var formPayload = {
        wm: "u",
        wm_id: wmId,
        page: "1",
        csrf_token: csrf,
        wm_result: nextStatus
      };
      webmakerPostForm_(session, "/superboard/adm/custom_reservation/update.php", formPayload, editUrl);
      var syncRes = syncWebmakerAll_(session);
      return { status: "success", wmId: wmId, nextStatus: nextStatus, sync: syncRes };
    }

    if (action === "webmakerReservationDelete") {
      var delResId = String(params.wmId || "").trim();
      if (!delResId) return { status: "error", message: "삭제할 예약 ID가 없습니다." };
      webmakerDeleteRow_(session, "/superboard/adm/custom_reservation", delResId);
      var syncAfterDel = syncWebmakerAll_(session);
      return { status: "success", wmId: delResId, sync: syncAfterDel };
    }

    if (action === "webmakerCrewSave") {
      var crewId = String(params.wmId || "").trim();
      var title = String(params.title || "").trim();
      var sort = String(params.sort !== undefined && params.sort !== "" ? params.sort : "0");
      var wmStatus = (params.status === "n") ? "n" : "y";
      if (!title) return { status: "error", message: "동아리명을 입력해주세요." };
      var isUpdate = !!crewId;
      var formUrl = isUpdate
        ? ("/superboard/adm/custom_crew/write.php?txt_search=&wm=u&wm_id=" + encodeURIComponent(crewId))
        : "/superboard/adm/custom_crew/write.php?wm=w&txt_search=";
      var htmlC = webmakerGetText_(session, formUrl);
      var csrfC = webmakerExtractCsrf_(htmlC);
      webmakerPostForm_(session, "/superboard/adm/custom_crew/update.php", {
        wm: isUpdate ? "u" : "w",
        wm_id: crewId,
        page: "1",
        csrf_token: csrfC,
        wm_title: title,
        wm_sort: sort,
        wm_status: wmStatus
      }, formUrl);
      var syncC = syncWebmakerAll_(session, { skipAutoBlock: true });
      return { status: "success", sync: syncC };
    }

    if (action === "webmakerCrewDelete") {
      var delCrewId = String(params.wmId || "").trim();
      if (!delCrewId) return { status: "error", message: "삭제할 동아리 ID가 없습니다." };
      webmakerDeleteRow_(session, "/superboard/adm/custom_crew", delCrewId);
      var syncCD = syncWebmakerAll_(session, { skipAutoBlock: true });
      return { status: "success", sync: syncCD };
    }

    if (action === "webmakerHolidayAdd") {
      var hCat = String(params.category || "").trim();
      var hDate = String(params.date || "").trim();
      if (!hCat || !/^\d{4}-\d{2}-\d{2}$/.test(hDate)) {
        return { status: "error", message: "구분과 날짜(YYYY-MM-DD)를 정확히 입력해주세요." };
      }
      var formHUrl = "/superboard/adm/custom_holiday/write.php?wm=w&txt_search=";
      var htmlH = webmakerGetText_(session, formHUrl);
      var csrfH = webmakerExtractCsrf_(htmlH);
      webmakerPostForm_(session, "/superboard/adm/custom_holiday/update.php", {
        wm: "w",
        wm_id: "",
        page: "1",
        csrf_token: csrfH,
        wm_category: hCat,
        wm_title: hDate
      }, formHUrl);
      var syncH = syncWebmakerAll_(session, { skipAutoBlock: true });
      return { status: "success", sync: syncH };
    }

    if (action === "webmakerHolidayDelete") {
      var delHId = String(params.wmId || "").trim();
      if (!delHId) return { status: "error", message: "삭제할 휴일 ID가 없습니다." };
      webmakerDeleteRow_(session, "/superboard/adm/custom_holiday", delHId);
      var syncHD = syncWebmakerAll_(session, { skipAutoBlock: true });
      return { status: "success", sync: syncHD };
    }

    if (action === "webmakerHolidayTimeAdd") {
      var htCat = String(params.category || "").trim();
      var htDate = String(params.date || "").trim();
      var htTime = String(params.time || "").trim();
      var htContent = String(params.content || "").trim();
      if (!htCat || !/^\d{4}-\d{2}-\d{2}$/.test(htDate) || !/^\d{2}:00~\d{2}:00$/.test(htTime)) {
        return { status: "error", message: "구분, 날짜(YYYY-MM-DD), 시간(HH:00~HH:00)을 확인해주세요." };
      }
      webmakerCreateHolidayTime_(session, htCat, htDate, htTime, htContent);
      var syncHT = syncWebmakerAll_(session, { skipAutoBlock: true });
      return { status: "success", sync: syncHT };
    }

    if (action === "webmakerHolidayTimeDelete") {
      var delHTId = String(params.wmId || "").trim();
      if (!delHTId) return { status: "error", message: "삭제할 휴일시간 ID가 없습니다." };
      webmakerDeleteRow_(session, "/superboard/adm/custom_holiday_time", delHTId);
      var syncHTD = syncWebmakerAll_(session, { skipAutoBlock: true });
      return { status: "success", sync: syncHTD };
    }

    return { status: "error", message: "알 수 없는 웹메이커 액션: " + action };
  } catch (err) {
    return { status: "error", message: err.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ── 웹메이커 HTTP 세션 클라이언트 ──────────────────────────────────────────
function webmakerLogin_() {
  var wm = getWebmakerConfig_();
  if (!wm.id || !wm.pw) {
    throw new Error("Apps Script 스크립트 속성에 WEBMAKER_ID / WEBMAKER_PW 가 설정되지 않았습니다.");
  }
  var jar = {};
  var r0 = UrlFetchApp.fetch(wm.baseUrl + "/superboard/adm/", {
    method: "get",
    followRedirects: false,
    muteHttpExceptions: true
  });
  mergeCookiesFromResponse_(jar, r0);

  var r1 = UrlFetchApp.fetch(wm.baseUrl + "/superboard/adm/login.php", {
    method: "post",
    followRedirects: false,
    muteHttpExceptions: true,
    headers: {
      Cookie: formatCookieHeader_(jar),
      Referer: wm.baseUrl + "/superboard/adm/"
    },
    payload: {
      memberid: wm.id,
      passwd: wm.pw
    }
  });
  mergeCookiesFromResponse_(jar, r1);

  // 로그인 검증
  var check = UrlFetchApp.fetch(wm.baseUrl + "/superboard/adm/custom_reservation/list.php", {
    method: "get",
    followRedirects: true,
    muteHttpExceptions: true,
    headers: { Cookie: formatCookieHeader_(jar) }
  });
  mergeCookiesFromResponse_(jar, check);
  var body = check.getContentText("UTF-8");
  if (body.indexOf('name="adminForm"') !== -1 || body.indexOf('name="passwd"') !== -1) {
    throw new Error("홈페이지 관리자 로그인에 실패했습니다. WEBMAKER_ID / WEBMAKER_PW 를 확인해주세요.");
  }
  return { baseUrl: wm.baseUrl, jar: jar };
}

function mergeCookiesFromResponse_(jar, res) {
  var hdrs = res.getAllHeaders();
  var sc = hdrs["Set-Cookie"] || hdrs["set-cookie"];
  if (!sc) return;
  var arr = Array.isArray(sc) ? sc : [sc];
  for (var i = 0; i < arr.length; i++) {
    var part = String(arr[i]).split(";")[0];
    var eq = part.indexOf("=");
    if (eq > 0) {
      var k = part.slice(0, eq).trim();
      var v = part.slice(eq + 1).trim();
      if (k) jar[k] = v;
    }
  }
}

function formatCookieHeader_(jar) {
  var out = [];
  for (var k in jar) out.push(k + "=" + jar[k]);
  return out.join("; ");
}

function webmakerGetText_(session, path) {
  var url = path.indexOf("http") === 0 ? path : (session.baseUrl + path);
  var res = UrlFetchApp.fetch(url, {
    method: "get",
    followRedirects: true,
    muteHttpExceptions: true,
    headers: {
      Cookie: formatCookieHeader_(session.jar),
      Referer: session.baseUrl + "/superboard/adm/main.php"
    }
  });
  mergeCookiesFromResponse_(session.jar, res);
  return res.getContentText("UTF-8");
}

function webmakerPostForm_(session, path, payload, refererPath) {
  var url = path.indexOf("http") === 0 ? path : (session.baseUrl + path);
  var res = UrlFetchApp.fetch(url, {
    method: "post",
    followRedirects: true,
    muteHttpExceptions: true,
    headers: {
      Cookie: formatCookieHeader_(session.jar),
      Referer: session.baseUrl + (refererPath || "/superboard/adm/main.php")
    },
    payload: payload
  });
  mergeCookiesFromResponse_(session.jar, res);
  return res.getContentText("UTF-8");
}

function webmakerExtractCsrf_(html) {
  var m = String(html || "").match(/<input[^>]*name=["']csrf_token["'][^>]*value=["']([^"']*)["']/i);
  if (m) return m[1];
  var m2 = String(html || "").match(/<input[^>]*value=["']([^"']*)["'][^>]*name=["']csrf_token["']/i);
  return m2 ? m2[1] : "";
}

function webmakerParseDeleteSpec_(listHtml) {
  var html = String(listHtml || "");
  var action = "./update.php";
  var wmVal = "d";
  var fnMatch = html.match(/function\s+boardDel\s*\([^)]*\)\s*\{([\s\S]*?)\}/);
  if (fnMatch) {
    var body = fnMatch[1];
    var actM = body.match(/\.action\s*=\s*["']([^"']+)["']/);
    if (actM) action = actM[1];
    var wmM = body.match(/\.wm\.value\s*=\s*["']([^"']+)["']/);
    if (wmM) wmVal = wmM[1];
  }
  return { action: action, wm: wmVal, csrf: webmakerExtractCsrf_(html) };
}

function webmakerDeleteRow_(session, moduleBase, wmId) {
  var listPath = moduleBase + "/list.php";
  var html = webmakerGetText_(session, listPath);
  var spec = webmakerParseDeleteSpec_(html);
  var targetPath = spec.action;
  if (targetPath.indexOf("./") === 0) targetPath = moduleBase + "/" + targetPath.slice(2);
  else if (targetPath.indexOf("/") !== 0 && targetPath.indexOf("http") !== 0) targetPath = moduleBase + "/" + targetPath;

  var payload = {
    wm: spec.wm || "d",
    wm_id: String(wmId),
    page: "1",
    txt_sdate: "",
    txt_edate: "",
    sel_search: "",
    txt_search: ""
  };
  if (spec.csrf) payload.csrf_token = spec.csrf;
  webmakerPostForm_(session, targetPath, payload, listPath);
}

function webmakerCreateHolidayTime_(session, category, dateISO, timeRange, content) {
  var formUrl = "/superboard/adm/custom_holiday_time/write.php?wm=w&txt_search=";
  var html = webmakerGetText_(session, formUrl);
  var csrf = webmakerExtractCsrf_(html);
  webmakerPostForm_(session, "/superboard/adm/custom_holiday_time/update.php", {
    wm: "w",
    wm_id: "",
    page: "1",
    csrf_token: csrf,
    wm_category: category,
    wm_title: dateISO,
    wm_time: timeRange,
    wm_content: content || ""
  }, formUrl);
}

// ── HTML 테이블 파서 ────────────────────────────────────────────────────────
function stripHtml_(s) {
  return String(s || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseListTableRows_(html) {
  var str = String(html || "");
  var tbMatch = str.match(/<table[^>]*class=["'][^"']*list[^"']*["'][^>]*>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i);
  if (!tbMatch) return [];
  var tbody = tbMatch[1];
  var rows = [];
  var trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  var trM;
  while ((trM = trRe.exec(tbody)) !== null) {
    var trHtml = trM[1];
    if (trHtml.indexOf("등록된 자료가 없습니다") !== -1) continue;
    var cells = [];
    var tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    var tdM;
    while ((tdM = tdRe.exec(trHtml)) !== null) {
      cells.push(stripHtml_(tdM[1]));
    }
    var idM = trHtml.match(/wm_id=(\d+)/) || trHtml.match(/boardDel\(\s*['"](\d+)['"]\s*\)/);
    var wmId = idM ? idM[1] : "";
    if (cells.length >= 3 && wmId) {
      rows.push({ wmId: wmId, cells: cells, raw: trHtml });
    }
  }
  return rows;
}

function hasNextPage_(html, curPage) {
  var nextP = curPage + 1;
  var re = new RegExp("(?:[?&]|&amp;)page=" + nextP + "(?:[&\"'\\s>]|$)", "i");
  return re.test(String(html || ""));
}

function fetchAllWebmakerReservations_(session, prevNoteCache) {
  var out = [];
  var seen = {};
  for (var p = 1; p <= 10; p++) {
    var html = webmakerGetText_(session, "/superboard/adm/custom_reservation/list.php?txt_sdate=&txt_edate=&sel_search=&txt_search=&page=" + p);
    var rows = parseListTableRows_(html);
    if (!rows.length) break;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (seen[r.wmId]) continue;
      seen[r.wmId] = true;
      var c = r.cells;
      // 0:chk, 1:순번, 2:구분, 3:날짜, 4:시간, 5:동아리명, 6:예약자, 7:연락처, 8:인원수, 9:신청상태, 10:등록일, 11:관리
      var category = c[2] || "";
      var dateISO = (c[3] || "").trim();
      var timeStr = (c[4] || "").trim();
      var crew = c[5] || "";
      var name = c[6] || "";
      var phone = maskPhone_(c[7] || "");
      var people = c[8] || "";
      var status = c[9] || "";
      var createdAt = c[10] || "";
      var room = WEBMAKER_CAT_TO_ROOM[category] || category;
      var note = (prevNoteCache && prevNoteCache[r.wmId] !== undefined) ? prevNoteCache[r.wmId] : null;
      if (note === null) {
        try {
          var dHtml = webmakerGetText_(session, "/superboard/adm/custom_reservation/write.php?txt_search=&wm=u&wm_id=" + encodeURIComponent(r.wmId));
          var nm = dHtml.match(/<th[^>]*>\s*요청사항\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
          note = nm ? stripHtml_(nm[1]) : "";
        } catch (ignored) { note = ""; }
      }
      var dateMeta = parseIsoDateMeta_(dateISO);
      var hours = parseWebmakerTimeToHours_(timeStr);
      out.push({
        id: r.wmId,
        category: category,
        room: room,
        date: dateISO,
        time: timeStr,
        hours: hours,
        hour: hours[0] || "",
        crew: crew,
        name: name,
        phone: phone,
        people: people,
        status: status,
        note: note || "",
        createdAt: createdAt,
        weekId: dateMeta.weekId,
        dayId: dateMeta.dayId,
        dayKor: dateMeta.dayKor,
        dateStr: dateMeta.dateStr,
        monthTab: dateMeta.monthTab
      });
    }
    if (!hasNextPage_(html, p)) break;
  }
  return out;
}

function fetchAllWebmakerCrews_(session, prevCrewCache) {
  var out = [];
  var seen = {};
  for (var p = 1; p <= 5; p++) {
    var html = webmakerGetText_(session, "/superboard/adm/custom_crew/list.php?page=" + p);
    var rows = parseListTableRows_(html);
    if (!rows.length) break;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (seen[r.wmId]) continue;
      seen[r.wmId] = true;
      var c = r.cells;
      // 0:chk, 1:순번, 2:제목, 3:등록일, 4:관리
      var meta = (prevCrewCache && prevCrewCache[r.wmId]) || null;
      var sortVal = meta ? meta.sort : 0;
      var statusVal = meta ? meta.status : "y";
      if (!meta) {
        try {
          var dHtml = webmakerGetText_(session, "/superboard/adm/custom_crew/write.php?txt_search=&wm=u&wm_id=" + encodeURIComponent(r.wmId));
          var sm = dHtml.match(/name=["']wm_sort["'][^>]*value=["']([^"']*)["']/i);
          if (sm) sortVal = parseInt(sm[1], 10) || 0;
          var stOff = /name=["']wm_status["'][^>]*value=["']n["'][^>]*checked/i.test(dHtml) ||
                      /value=["']n["'][^>]*name=["']wm_status["'][^>]*checked/i.test(dHtml);
          statusVal = stOff ? "n" : "y";
        } catch (ignored) {}
      }
      out.push({
        id: r.wmId,
        title: c[2] || "",
        sort: sortVal,
        status: statusVal,
        createdAt: c[3] || ""
      });
    }
    if (!hasNextPage_(html, p)) break;
  }
  return out;
}

function fetchAllWebmakerHolidays_(session) {
  var out = [];
  var seen = {};
  for (var p = 1; p <= 5; p++) {
    var html = webmakerGetText_(session, "/superboard/adm/custom_holiday/list.php?page=" + p);
    var rows = parseListTableRows_(html);
    if (!rows.length) break;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (seen[r.wmId]) continue;
      seen[r.wmId] = true;
      var c = r.cells;
      // 0:chk, 1:순번, 2:구분, 3:제목(날짜), 4:등록일, 5:관리
      var category = c[2] || "";
      out.push({
        id: r.wmId,
        category: category,
        room: WEBMAKER_CAT_TO_ROOM[category] || category,
        date: (c[3] || "").trim(),
        createdAt: c[4] || ""
      });
    }
    if (!hasNextPage_(html, p)) break;
  }
  return out;
}

function fetchAllWebmakerHolidayTimes_(session, prevMetaCache, autoSlotContentMap) {
  var out = [];
  var seen = {};
  var detailFetchCount = 0;
  for (var p = 1; p <= 40; p++) {
    var html = webmakerGetText_(session, "/superboard/adm/custom_holiday_time/list.php?page=" + p);
    var rows = parseListTableRows_(html);
    if (!rows.length) break;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (seen[r.wmId]) continue;
      seen[r.wmId] = true;
      var c = r.cells;
      // 0:chk, 1:순번, 2:구분, 3:제목(날짜), 4:시간, 5:등록일, 6:관리
      var category = c[2] || "";
      var dateISO = (c[3] || "").trim();
      var timeStr = (c[4] || "").trim();
      var createdAt = c[5] || "";
      var slotKey = category + "|" + dateISO + "|" + timeStr;
      var cached = prevMetaCache && prevMetaCache[r.wmId];
      var content = cached ? cached.content : null;
      var isAuto = cached ? !!cached.isAuto : false;
      if (content === null && autoSlotContentMap && autoSlotContentMap[slotKey] !== undefined) {
        content = autoSlotContentMap[slotKey];
        isAuto = isAutoBlockContent_(content);
      }
      if (content === null && detailFetchCount < 45) {
        detailFetchCount++;
        try {
          var dHtml = webmakerGetText_(session, "/superboard/adm/custom_holiday_time/write.php?txt_search=&wm=u&wm_id=" + encodeURIComponent(r.wmId));
          var cm = dHtml.match(/name=["']wm_content["'][^>]*value=["']([^"']*)["']/i) ||
                   dHtml.match(/value=["']([^"']*)["'][^>]*name=["']wm_content["']/i);
          content = cm ? stripHtml_(cm[1]) : "";
          isAuto = isAutoBlockContent_(content);
        } catch (ignored) { content = ""; }
      }
      if (content === null) content = "";
      var hours = parseWebmakerTimeToHours_(timeStr);
      out.push({
        id: r.wmId,
        category: category,
        room: WEBMAKER_CAT_TO_ROOM[category] || category,
        date: dateISO,
        time: timeStr,
        hour: hours[0] || "",
        content: content,
        isAuto: isAuto || isAutoBlockContent_(content),
        createdAt: createdAt
      });
    }
    if (!hasNextPage_(html, p)) break;
  }
  return out;
}

// ── 메인 전체 양방향 동기화 ─────────────────────────────────────────────────
function syncWebmakerAll_(existingSession, opts) {
  opts = opts || {};
  var cfg = getConfig_();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) {
    return { status: "error", message: "Supabase 설정이 없습니다." };
  }
  var session = existingSession || webmakerLogin_();
  var prevState = loadWebmakerStateFromSupabase_();

  // 캐시 맵 구성
  var prevNoteCache = {};
  var prevResById = {};
  var prevResList = prevState.reservations || [];
  for (var i = 0; i < prevResList.length; i++) {
    prevResById[prevResList[i].id] = prevResList[i];
    if (prevResList[i].note !== undefined) prevNoteCache[prevResList[i].id] = prevResList[i].note;
  }
  var prevCrewCache = {};
  var prevCrewList = prevState.crews || [];
  for (var ci = 0; ci < prevCrewList.length; ci++) prevCrewCache[prevCrewList[ci].id] = prevCrewList[ci];
  var prevHtMeta = {};
  var prevHtList = prevState.holidayTimes || [];
  for (var hi = 0; hi < prevHtList.length; hi++) {
    prevHtMeta[prevHtList[hi].id] = { content: prevHtList[hi].content || "", isAuto: !!prevHtList[hi].isAuto };
  }

  var loggedCreates = prevState.loggedCreates || {};
  var loggedApproves = prevState.loggedApproves || {};
  var loggedCancels = prevState.loggedCancels || {};

  // 1) 홈페이지 4개 메뉴 조회
  var reservations = fetchAllWebmakerReservations_(session, prevNoteCache);
  var crews = fetchAllWebmakerCrews_(session, prevCrewCache);
  var holidays = fetchAllWebmakerHolidays_(session);
  var holidayTimes = fetchAllWebmakerHolidayTimes_(session, prevHtMeta);

  var sbHeaders = {
    apikey: cfg.supabaseKey,
    Authorization: "Bearer " + cfg.supabaseKey,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal"
  };

  // 2) 신청내역관리 → Supabase reservations + 구글시트 + activity_logs
  var activeUpsertRows = [];
  var activeWmIds = {};
  var sheetWritten = 0;
  var cancelLogged = 0;

  for (var ri = 0; ri < reservations.length; ri++) {
    var r = reservations[ri];
    var prevR = prevResById[r.id];
    var isActive = (r.status === "신청대기" || r.status === "신청완료");
    var isCancelled = (r.status === "신청취소");

    if (isActive && r.weekId && r.dayId && r.hours.length > 0 && r.room) {
      activeWmIds[r.id] = true;
      var statusCode = (r.status === "신청대기") ? "pending" : "approved";
      var prefix = (r.status === "신청대기") ? "[홈페이지·대기] " : "[홈페이지] ";
      var label = prefix + (r.crew || r.name || "예약");
      var noteText = "[홈페이지 " + r.status + "] 동아리: " + (r.crew || "-") +
        (r.people ? (" · " + r.people + "명") : "") +
        (r.note ? (" · 요청: " + r.note) : "");
      var memoText = "wm_id:" + r.id + " · 연락처:" + (r.phone || "-") + " · 등록:" + (r.createdAt || "-");

      for (var hk = 0; hk < r.hours.length; hk++) {
        var hr = r.hours[hk];
        var slotKey = (hr + "-" + r.room).replace(/\//g, "_");
        activeUpsertRows.push({
          key: slotKey,
          week_id: r.weekId,
          day_id: r.dayId,
          team_id: "dahim",
          team_name: r.crew || "홈페이지 예약",
          team_key: "webmaker:" + r.id,
          user_id: "webmaker_home",
          user_name: r.name || r.crew || "홈페이지",
          leader_name: r.name || "",
          applicant_name: (r.name || "") + (r.crew ? (" (" + r.crew + ")") : ""),
          room: r.room,
          hour: hr,
          status: statusCode,
          is_fixed: false,
          note: noteText,
          lesson_name: label,
          memo: memoText,
          sheet_color: statusCode === "pending" ? "#fff7ed" : "#cfe2f3",
          sheet_owner: "홈페이지(" + r.category + ")",
          department: r.crew || "",
          dept_mode: "team",
          updated_by: "webmaker:" + r.id,
          tags: ["webmaker", "wm_id:" + r.id, r.status]
        });
      }

      // 활동 로그: 신규 접수 / 승인
      if (!loggedCreates[r.id]) {
        loggedCreates[r.id] = new Date().toISOString();
        insertActivityLogSupabase_(cfg, "홈페이지_예약연동", r.date + " " + r.time + " " + r.room + " (" + (r.crew || "-") + " · " + (r.name || "-") + " · " + r.status + ")", {
          week_id: r.weekId, day: r.dayId, room: r.room, hour: r.hours[0],
          after: { wmId: r.id, status: r.status, crew: r.crew, name: r.name, people: r.people, note: r.note }
        });
      }
      if (r.status === "신청완료" && (!prevR || prevR.status !== "신청완료") && !loggedApproves[r.id]) {
        loggedApproves[r.id] = new Date().toISOString();
        insertActivityLogSupabase_(cfg, "홈페이지_예약승인", r.date + " " + r.time + " " + r.room + " (" + (r.crew || "-") + " · " + (r.name || "-") + ")", {
          week_id: r.weekId, day: r.dayId, room: r.room, hour: r.hours[0],
          before: prevR ? { status: prevR.status } : null,
          after: { wmId: r.id, status: "신청완료", crew: r.crew, name: r.name, note: r.note }
        });
      }

      // 구글 스프레드시트 반영 (신규이거나 상태/시간/공간 변경 시)
      var needsSheetWrite = !prevR || prevR.status !== r.status || prevR.date !== r.date || prevR.time !== r.time || prevR.room !== r.room;
      if (prevR && (prevR.date !== r.date || prevR.time !== r.time || prevR.room !== r.room)) {
        deleteWebmakerReservationFromSupabase_(cfg, r.id);
      }
      if (needsSheetWrite) {
        if (prevR && (prevR.status === "신청대기" || prevR.status === "신청완료")) {
          removeWebmakerReservationFromSheet_(prevR);
        }
        writeWebmakerReservationToSheet_(r);
        sheetWritten++;
      }
    } else if (isCancelled) {
      // Supabase 삭제 + 구글시트 제거 + 취소 로그
      deleteWebmakerReservationFromSupabase_(cfg, r.id);
      if (prevR && (prevR.status === "신청대기" || prevR.status === "신청완료")) {
        removeWebmakerReservationFromSheet_(prevR);
      } else if (!loggedCancels[r.id]) {
        removeWebmakerReservationFromSheet_(r);
      }
      if (!loggedCancels[r.id]) {
        loggedCancels[r.id] = new Date().toISOString();
        cancelLogged++;
        insertActivityLogSupabase_(cfg, "홈페이지_예약취소", r.date + " " + r.time + " " + r.room + " (" + (r.crew || "-") + " · " + (r.name || "-") + ")", {
          week_id: r.weekId, day: r.dayId, room: r.room, hour: r.hours[0] || "",
          before: prevR ? { status: prevR.status, crew: prevR.crew, name: prevR.name, note: prevR.note } : null,
          after: { wmId: r.id, status: "신청취소", crew: r.crew, name: r.name, note: r.note || "홈페이지 신청취소" }
        });
      }
    }
  }

  // 이전에 활성 상태였는데 홈페이지에서 아예 삭제된 예약 처리
  var curIdsMap = {};
  for (var x = 0; x < reservations.length; x++) curIdsMap[reservations[x].id] = true;
  for (var pi = 0; pi < prevResList.length; pi++) {
    var oldR = prevResList[pi];
    if (!curIdsMap[oldR.id]) {
      deleteWebmakerReservationFromSupabase_(cfg, oldR.id);
      if (oldR.status === "신청대기" || oldR.status === "신청완료") {
        removeWebmakerReservationFromSheet_(oldR);
        if (!loggedCancels[oldR.id]) {
          loggedCancels[oldR.id] = new Date().toISOString();
          cancelLogged++;
          insertActivityLogSupabase_(cfg, "홈페이지_예약취소", oldR.date + " " + oldR.time + " " + oldR.room + " (" + (oldR.crew || "-") + " · 삭제됨)", {
            week_id: oldR.weekId, day: oldR.dayId, room: oldR.room, hour: oldR.hour || "",
            before: { status: oldR.status, crew: oldR.crew, name: oldR.name, note: oldR.note },
            after: { wmId: oldR.id, status: "삭제됨", note: "홈페이지 관리자에서 삭제됨" }
          });
        }
      }
    }
  }

  // 기존 Supabase webmaker_home 행 중 현재 활성 목록에 없는 잔여 행 정리 후 업서트
  if (activeUpsertRows.length > 0) {
    postInChunks_(cfg.supabaseUrl + "/rest/v1/reservations?on_conflict=week_id,day_id,key", sbHeaders, activeUpsertRows, 200);
  }

  // 3) 역방향 자동차단: 우리 예약시스템/구글시트 기존 예약 → 홈페이지 휴일시간관리(custom_holiday_time)
  var autoBlockStats = { added: 0, removed: 0, totalAuto: 0 };
  if (!opts.skipAutoBlock) {
    autoBlockStats = syncPlatformBookingsToWebmaker_(cfg, session, reservations, holidays, holidayTimes);
    if (autoBlockStats.added > 0 || autoBlockStats.removed > 0) {
      // 변경이 있었다면 최신 holidayTimes 재조회 (방금 추가한 슬롯은 write.php 재조회 없이 즉시 매핑)
      var updatedMeta = {};
      for (var m = 0; m < holidayTimes.length; m++) {
        updatedMeta[holidayTimes[m].id] = { content: holidayTimes[m].content, isAuto: holidayTimes[m].isAuto };
      }
      holidayTimes = fetchAllWebmakerHolidayTimes_(session, updatedMeta, autoBlockStats.addedMap || {});
    }
  }
  autoBlockStats.totalAuto = holidayTimes.filter(function(h) { return h.isAuto; }).length;

  // 4) Supabase app_settings 에 통합 스냅샷 저장
  var nowIso = new Date().toISOString();
  var fullState = {
    lastSyncedAt: nowIso,
    reservations: reservations,
    crews: crews,
    holidays: holidays,
    holidayTimes: holidayTimes,
    loggedCreates: loggedCreates,
    loggedApproves: loggedApproves,
    loggedCancels: loggedCancels,
    stats: {
      reservations: reservations.length,
      activeReservations: Object.keys(activeWmIds).length,
      crews: crews.length,
      holidays: holidays.length,
      holidayTimes: holidayTimes.length,
      autoBlocks: autoBlockStats.totalAuto,
      autoAdded: autoBlockStats.added,
      autoRemoved: autoBlockStats.removed,
      sheetWritten: sheetWritten,
      cancelLogged: cancelLogged
    }
  };

  // 프론트엔드 시간표용 경량 블록 목록 (개인정보 없음, 수동 휴일/휴일시간만)
  var manualHolidayTimes = holidayTimes.filter(function(ht) { return !ht.isAuto; }).map(function(ht) {
    return { id: ht.id, category: ht.category, room: ht.room, date: ht.date, time: ht.time, hour: ht.hour, content: ht.content };
  });

  UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/app_settings?on_conflict=key", {
    method: "post",
    muteHttpExceptions: true,
    headers: sbHeaders,
    payload: JSON.stringify([
      { key: "webmaker_sync_state", value: fullState, updated_at: nowIso, updated_by: "webmaker_sync" },
      {
        key: "webmaker_blocks",
        value: { updatedAt: nowIso, holidays: holidays, holidayTimes: manualHolidayTimes },
        updated_at: nowIso,
        updated_by: "webmaker_sync"
      }
    ])
  });

  if (sheetWritten > 0 || cancelLogged > 0 || autoBlockStats.added > 0 || autoBlockStats.removed > 0) {
    notifyKioskWebhook_(cfg, "schedule.changed", {
      source: "webmaker_sync",
      stats: fullState.stats,
      lastSyncedAt: nowIso
    });
  }

  return { status: "success", stats: fullState.stats, lastSyncedAt: nowIso, state: fullState };
}

// 키오스크 웹훅 발송 헬퍼 (홈페이지/구글시트 변경 시 구독 중인 키오스크에 실시간 알림)
function notifyKioskWebhook_(cfg, eventName, data) {
  try {
    if (!cfg || !cfg.supabaseUrl) return;
    UrlFetchApp.fetch(cfg.supabaseUrl + "/functions/v1/kiosk-api/v1/internal/dispatch", {
      method: "post",
      muteHttpExceptions: true,
      contentType: "application/json",
      headers: {
        "X-Internal-Secret": cfg.apiToken || SECRET_API_TOKEN
      },
      payload: JSON.stringify({ event: eventName, data: data || {} })
    });
  } catch (ignored) {}
}

// ── 예약시스템/구글시트 기존 예약 → 홈페이지 휴일시간 자동차단 ───────────────
function syncPlatformBookingsToWebmaker_(cfg, session, wmReservations, wmHolidays, wmHolidayTimes) {
  var targetRooms = ["소리나루", "콤마 스튜디오", "건강나루"];
  var now = new Date();
  // KST 기준 오늘 ~ +45일 (개별 예약은 45일, 정규 수업은 +14일 롤링 차단)
  var todayKst = new Date(Utilities.formatDate(now, "Asia/Seoul", "yyyy-MM-dd") + "T00:00:00+09:00");
  var windowDays = 45;
  var regularWindowDays = 14;

  var dateList = [];
  var weekSet = {};
  var monthSet = {};
  for (var d = 0; d <= windowDays; d++) {
    var dt = new Date(todayKst.getTime() + d * 86400000);
    var iso = Utilities.formatDate(dt, "Asia/Seoul", "yyyy-MM-dd");
    var mKey = iso.slice(0, 7);
    var meta = parseIsoDateMeta_(iso);
    dateList.push({ iso: iso, weekId: meta.weekId, dayId: meta.dayId, monthKey: mKey, dayOffset: d });
    weekSet[meta.weekId] = true;
    if (d <= regularWindowDays) monthSet[mKey] = true;
  }

  // 홈페이지 자체 활성 예약 / 수동 휴일 / 수동 휴일시간 인덱스 (중복 등록 방지)
  var wmActiveSlot = {};
  for (var i = 0; i < wmReservations.length; i++) {
    var r = wmReservations[i];
    if (r.status !== "신청대기" && r.status !== "신청완료") continue;
    for (var hi = 0; hi < r.hours.length; hi++) {
      var wt = hourToWebmakerTime_(r.hours[hi]);
      if (wt) wmActiveSlot[r.category + "|" + r.date + "|" + wt] = true;
    }
  }
  var manualHolidayDay = {};
  for (var h = 0; h < wmHolidays.length; h++) {
    manualHolidayDay[wmHolidays[h].category + "|" + wmHolidays[h].date] = true;
  }
  var manualHolidayTimeSlot = {};
  var existingAutoByKey = {};
  var duplicateAutoRows = [];
  for (var t = 0; t < wmHolidayTimes.length; t++) {
    var ht = wmHolidayTimes[t];
    var k = ht.category + "|" + ht.date + "|" + ht.time;
    if (ht.isAuto) {
      if (existingAutoByKey[k]) duplicateAutoRows.push(ht);
      else existingAutoByKey[k] = ht;
    } else {
      manualHolidayTimeSlot[k] = ht;
    }
  }

  // Supabase 에서 기간 내 예약(user_id != webmaker_home) + 월별 정규일정 + 수동 고정일정 조회
  var headers = { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey };
  var weekList = Object.keys(weekSet);
  var resRows = [];
  if (weekList.length > 0) {
    try {
      var encRooms = encodeURIComponent("(" + targetRooms.join(",") + ")");
      var rRes = UrlFetchApp.fetch(
        cfg.supabaseUrl + "/rest/v1/reservations?week_id=in.(" + weekList.join(",") + ")&user_id=neq.webmaker_home&room=in." + encRooms + "&select=week_id,day_id,room,hour,team_name,lesson_name&limit=1000",
        { method: "get", muteHttpExceptions: true, headers: headers }
      );
      if (rRes.getResponseCode() === 200) resRows = JSON.parse(rRes.getContentText()) || [];
    } catch (ignored) {}
  }

  // 월별 시트 정규 시간표(sheet_month_YYYY-MM) 로드
  var monthSchedulesByKey = {};
  var mKeys = Object.keys(monthSet);
  for (var mi = 0; mi < mKeys.length; mi++) {
    try {
      var mRes = UrlFetchApp.fetch(
        cfg.supabaseUrl + "/rest/v1/app_settings?key=eq.sheet_month_" + mKeys[mi] + "&select=value",
        { method: "get", muteHttpExceptions: true, headers: headers }
      );
      if (mRes.getResponseCode() === 200) {
        var mRows = JSON.parse(mRes.getContentText()) || [];
        if (mRows[0] && mRows[0].value && Array.isArray(mRows[0].value.schedules)) {
          monthSchedulesByKey[mKeys[mi]] = mRows[0].value.schedules;
        }
      }
    } catch (ignored) {}
  }

  // 수동 고정일정 (fixed_schedules) 로드
  var fixedRows = [];
  try {
    var fRes = UrlFetchApp.fetch(
      cfg.supabaseUrl + "/rest/v1/fixed_schedules?select=id,day,room,start_hour,end_hour,team_id,team_name,data&limit=500",
      { method: "get", muteHttpExceptions: true, headers: headers }
    );
    if (fRes.getResponseCode() === 200) fixedRows = JSON.parse(fRes.getContentText()) || [];
  } catch (ignored) {}

  // 기간 내 원하는 자동차단 슬롯 맵 계산
  var desired = {};
  var dateByWeekDay = {};
  for (var di = 0; di < dateList.length; di++) {
    dateByWeekDay[dateList[di].weekId + "|" + dateList[di].dayId] = dateList[di].iso;
  }

  // (a) 개별 예약(플랫폼 + 날짜 지정 구글시트 예약) — 최대 45일 앞까지 차단
  for (var ri = 0; ri < resRows.length; ri++) {
    var rr = resRows[ri];
    var cat = ROOM_TO_WEBMAKER_CAT[rr.room];
    var wt1 = hourToWebmakerTime_(rr.hour);
    var dIso = dateByWeekDay[rr.week_id + "|" + rr.day_id];
    if (!cat || !wt1 || !dIso) continue;
    var dk = cat + "|" + dIso + "|" + wt1;
    if (wmActiveSlot[dk] || manualHolidayDay[cat + "|" + dIso] || manualHolidayTimeSlot[dk]) continue;
    desired[dk] = { category: cat, date: dIso, time: wt1, title: rr.lesson_name || rr.team_name || "예약됨" };
  }

  // (b) 정규/고정 일정 (+14일 롤링) — 빈 부서관리블록(isDeptBlock), 취소선(strikethrough), 그리고 '다힘'(동아리 예약 오픈 시간!)은 제외!
  for (var dj = 0; dj < dateList.length; dj++) {
    var dl = dateList[dj];
    if (dl.dayOffset > regularWindowDays) continue;
    var mScheds = monthSchedulesByKey[dl.monthKey];
    var activeFixed = [];
    if (mScheds && mScheds.length > 0) {
      for (var s = 0; s < mScheds.length; s++) {
        if (mScheds[s].day === dl.dayId) activeFixed.push(mScheds[s]);
      }
      for (var fx = 0; fx < fixedRows.length; fx++) {
        var fd = fixedRows[fx].data || {};
        if (fixedRows[fx].day === dl.dayId && fd.source !== "google_sheets") {
          activeFixed.push({
            room: fixedRows[fx].room, startHour: fixedRows[fx].start_hour, endHour: fixedRows[fx].end_hour,
            teamId: fixedRows[fx].team_id, teamName: fixedRows[fx].team_name,
            isDeptBlock: !!fd.isDeptBlock, strikethrough: !!fd.strikethrough
          });
        }
      }
    } else {
      for (var fy = 0; fy < fixedRows.length; fy++) {
        var fd2 = fixedRows[fy].data || {};
        if (fixedRows[fy].day === dl.dayId) {
          activeFixed.push({
            room: fixedRows[fy].room, startHour: fixedRows[fy].start_hour, endHour: fixedRows[fy].end_hour,
            teamId: fixedRows[fy].team_id, teamName: fixedRows[fy].team_name,
            isDeptBlock: !!fd2.isDeptBlock, strikethrough: !!fd2.strikethrough
          });
        }
      }
    }

    for (var af = 0; af < activeFixed.length; af++) {
      var fs = activeFixed[af];
      if (fs.isDeptBlock || fs.strikethrough) continue;
      // 시트의 '다힘' 전용시간은 다힘 동아리들이 홈페이지에서 예약할 수 있게 열어둔 시간이므로 차단하지 않음!
      var tn = String(fs.teamName || "").trim();
      if (tn === "다힘" || (fs.teamId === "dahim" && /^다힘(\s*전용)?$/.test(tn))) continue;
      var fCat = ROOM_TO_WEBMAKER_CAT[fs.room];
      if (!fCat) continue;
      var sh = parseInt(String(fs.startHour || "").split(":")[0], 10);
      var eh = parseInt(String(fs.endHour || "").split(":")[0], 10);
      if (isNaN(sh) || isNaN(eh) || eh <= sh) continue;
      for (var hNum = sh; hNum < eh; hNum++) {
        var hStr = ("0" + hNum).slice(-2) + ":00";
        var fWt = hourToWebmakerTime_(hStr);
        if (!fWt) continue;
        var fk = fCat + "|" + dl.iso + "|" + fWt;
        if (wmActiveSlot[fk] || manualHolidayDay[fCat + "|" + dl.iso] || manualHolidayTimeSlot[fk]) continue;
        if (!desired[fk]) {
          desired[fk] = { category: fCat, date: dl.iso, time: fWt, title: tn || "정규일정" };
        }
      }
    }
  }

  // Diff 실행 (1회 실행당 최대 50건 제한으로 타임아웃 방지)
  var added = 0;
  var removed = 0;
  var addedMap = {};
  var MAX_OPS = 50;

  // 중복 자동차단 행 우선 정리
  for (var dupI = 0; dupI < duplicateAutoRows.length && removed < MAX_OPS; dupI++) {
    try {
      webmakerDeleteRow_(session, "/superboard/adm/custom_holiday_time", duplicateAutoRows[dupI].id);
      removed++;
    } catch (ignored) {}
  }

  // 더 이상 예약이 없거나(취소됨 / 다힘 오픈시간) 지난 날짜의 자동차단 행 삭제
  var todayIso = dateList[0].iso;
  for (var exKey in existingAutoByKey) {
    if (removed >= MAX_OPS) break;
    var ex = existingAutoByKey[exKey];
    if (ex.date < todayIso || !desired[exKey]) {
      try {
        webmakerDeleteRow_(session, "/superboard/adm/custom_holiday_time", ex.id);
        removed++;
      } catch (ignored) {}
    }
  }

  // 신규 자동차단 행 추가
  for (var addKey in desired) {
    if (added >= MAX_OPS) break;
    if (!existingAutoByKey[addKey]) {
      var item = desired[addKey];
      var label = WEBMAKER_AUTO_PREFIX + " " + String(item.title || "").slice(0, 40);
      try {
        webmakerCreateHolidayTime_(session, item.category, item.date, item.time, label);
        addedMap[addKey] = label;
        added++;
      } catch (ignored) {}
    }
  }

  return { added: added, removed: removed, addedMap: addedMap, desiredCount: Object.keys(desired).length };
}

// 예약 플랫폼에서 소리나루/콤마스튜디오/건강나루 예약·취소 즉시 홈페이지 차단/해제
function syncPlatformSlotToWebmaker_(action, params) {
  var cat = ROOM_TO_WEBMAKER_CAT[params.room];
  var dateISO = String(params.dateISO || "").trim();
  if (!cat || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return;

  var startNum = parseInt(String(params.time || "").split(":")[0], 10);
  var endNum = params.endHour ? parseInt(String(params.endHour).split(":")[0], 10) : (startNum + 1);
  if (isNaN(startNum) || isNaN(endNum) || endNum <= startNum) return;

  var wmTimes = [];
  for (var h = startNum; h < endNum; h++) {
    var wt = hourToWebmakerTime_(("0" + h).slice(-2) + ":00");
    if (wt) wmTimes.push(wt);
  }
  if (!wmTimes.length) return;

  var session = webmakerLogin_();
  var prevState = loadWebmakerStateFromSupabase_();
  var prevMeta = {};
  (prevState.holidayTimes || []).forEach(function(ht) { prevMeta[ht.id] = { content: ht.content, isAuto: ht.isAuto }; });
  var currentHT = fetchAllWebmakerHolidayTimes_(session, prevMeta);

  if (action === "reserve") {
    var existingSet = {};
    for (var i = 0; i < currentHT.length; i++) {
      existingSet[currentHT[i].category + "|" + currentHT[i].date + "|" + currentHT[i].time] = true;
    }
    var label = WEBMAKER_AUTO_PREFIX + " " + String(params.teamName || "예약").slice(0, 40);
    for (var j = 0; j < wmTimes.length; j++) {
      var k = cat + "|" + dateISO + "|" + wmTimes[j];
      if (!existingSet[k]) {
        webmakerCreateHolidayTime_(session, cat, dateISO, wmTimes[j], label);
      }
    }
  } else if (action === "cancel") {
    for (var c = 0; c < currentHT.length; c++) {
      var ht = currentHT[c];
      if (ht.isAuto && ht.category === cat && ht.date === dateISO && wmTimes.indexOf(ht.time) !== -1) {
        webmakerDeleteRow_(session, "/superboard/adm/custom_holiday_time", ht.id);
      }
    }
  }
}

// ── 구글시트 / Supabase / 로그 헬퍼 ────────────────────────────────────────
function writeWebmakerReservationToSheet_(r) {
  if (!r.room || !r.dayKor || !r.hours || !r.hours.length) return;
  var startH = r.hours[0];
  var endNum = parseInt(r.hours[r.hours.length - 1].split(":")[0], 10) + 1;
  var endH = ("0" + endNum).slice(-2) + ":00";
  var prefix = (r.status === "신청대기") ? "[홈페이지·대기] " : "[홈페이지] ";
  var teamName = prefix + (r.crew || r.name || "예약");
  var noteParts = [];
  if (r.people) noteParts.push(r.people + "명");
  if (r.note) noteParts.push(r.note);
  writeBookingToSheet_({
    action: "reserve",
    day: r.dayKor,
    time: startH,
    endHour: endH,
    room: r.room,
    teamName: teamName,
    leaderName: r.name || "",
    dateStr: r.dateStr,
    note: noteParts.join(" · "),
    activeTabName: r.monthTab || "AUTO"
  });
}

function removeWebmakerReservationFromSheet_(r) {
  if (!r.room || !r.dayKor || !r.hours || !r.hours.length) return;
  var prefix = (r.status === "신청대기") ? "[홈페이지·대기] " : "[홈페이지] ";
  var teamName = prefix + (r.crew || r.name || "예약");
  writeBookingToSheet_({
    action: "cancel",
    day: r.dayKor,
    time: r.hours[0],
    room: r.room,
    teamName: teamName,
    dateStr: r.dateStr,
    activeTabName: r.monthTab || "AUTO"
  });
}

function deleteWebmakerReservationFromSupabase_(cfg, wmId) {
  UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/reservations?user_id=eq.webmaker_home&updated_by=eq.webmaker:" + encodeURIComponent(wmId), {
    method: "delete",
    muteHttpExceptions: true,
    headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey }
  });
}

function insertActivityLogSupabase_(cfg, logType, actionText, extra) {
  extra = extra || {};
  UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/activity_logs", {
    method: "post",
    muteHttpExceptions: true,
    headers: {
      apikey: cfg.supabaseKey,
      Authorization: "Bearer " + cfg.supabaseKey,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    payload: JSON.stringify({
      log_type: logType,
      action: actionText,
      user_id: "webmaker_home",
      user_name: "홈페이지연동",
      team_id: "dahim",
      team_name: (extra.after && extra.after.crew) || (extra.before && extra.before.crew) || "홈페이지",
      room: extra.room || "",
      hour: extra.hour || "",
      day: extra.day || "",
      week_id: extra.week_id || "",
      data: {
        displayName: "홈페이지(다힘)",
        userRole: "system",
        before: extra.before || null,
        after: extra.after || null
      }
    })
  });
}

function loadWebmakerStateFromSupabase_() {
  var cfg = getConfig_();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) return {};
  try {
    var res = UrlFetchApp.fetch(cfg.supabaseUrl + "/rest/v1/app_settings?key=eq.webmaker_sync_state&select=value", {
      method: "get",
      muteHttpExceptions: true,
      headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey }
    });
    if (res.getResponseCode() === 200) {
      var rows = JSON.parse(res.getContentText()) || [];
      if (rows[0] && rows[0].value) return rows[0].value;
    }
  } catch (ignored) {}
  return {};
}

function hourToWebmakerTime_(hourStr) {
  var h = String(hourStr || "").trim();
  if (WEBMAKER_ALLOWED_HOURS.indexOf(h) === -1) return "";
  var n = parseInt(h.split(":")[0], 10);
  return ("0" + n).slice(-2) + ":00~" + ("0" + (n + 1)).slice(-2) + ":00";
}

function parseWebmakerTimeToHours_(timeStr) {
  var m = String(timeStr || "").match(/(\d{1,2}):\d{2}\s*[~-]\s*(\d{1,2}):\d{2}/);
  if (!m) return [];
  var s = parseInt(m[1], 10), e = parseInt(m[2], 10);
  if (isNaN(s) || isNaN(e) || e <= s) return [];
  var out = [];
  for (var h = s; h < e; h++) out.push(("0" + h).slice(-2) + ":00");
  return out;
}

function parseIsoDateMeta_(iso) {
  var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { weekId: "", dayId: "", dayKor: "", dateStr: "", monthTab: "" };
  var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
  var dt = new Date(y, mo - 1, d);
  var korShort = ["일","월","화","수","목","금","토"];
  var korFull = ["일요일","월요일","화요일","수요일","목요일","금요일","토요일"];
  var dow = dt.getDay();
  return {
    weekId: getWeekId_(dt),
    dayId: DAY_INDEX_TO_ID[dow],
    dayKor: korFull[dow],
    dateStr: mo + "/" + d + "(" + korShort[dow] + ")",
    monthTab: y + "년 " + mo + "월"
  };
}

function maskPhone_(raw) {
  var s = String(raw || "").trim();
  var m = s.match(/^(\d{2,3})-(\d{3,4})-(\d{4})$/);
  if (m) return m[1] + "-****-" + m[3];
  return s;
}
