# 유스나루 공간 예약 시스템 — 키오스크 API · 웹훅(Webhook) 연동 가이드

마포청소년센터 유스나루 공간 예약 시스템(`https://space.youthnaroo.or.kr`)을 **현장 키오스크 · 전광판 · 출입/도어락 시스템**과 양방향으로 연결하기 위한 REST API 및 실시간 웹훅(Webhook) 연동 가이드입니다.

- **API 버전**: `v1` (`1.0.0`)
- **Base URL**: `https://cxgozixnyphebskuhyjk.supabase.co/functions/v1/kiosk-api`
- **OpenAPI 스펙**: `docs/kiosk-openapi.yaml` (Swagger UI / Postman / Insomnia 바로 임포트 가능)
- **운영 시간**: 매일 `09:00` ~ `22:00` (1시간 단위 13개 슬롯: `09:00` ~ `21:00`)

---

## 1. 전체 연동 아키텍처

```
[키오스크 / 전광판]
   │  ▲
   │  │  ① REST API (HTTPS + X-API-Key)
   │  │     - 현황판 조회 (/v1/schedule/now, /v1/schedule)
   │  │     - 빈 시간 조회 (/v1/availability)
   │  │     - 현장 예약 / 수정 / 입실 체크인 / 취소
   │  │
   │  │  ② Webhook Push (HTTPS POST + HMAC-SHA256 서명)
   │  │     - 웹/모바일/구글시트/홈페이지/타 키오스크 예약 변동 즉시 통보
   ▼  │
[Supabase Edge Function: kiosk-api]
   ├── Supabase DB (reservations, fixed_schedules, room_blocks, api_keys, webhook_endpoints)
   ├── Google Sheets (월별 시간표 자동 기록/병합/삭제)
   └── 웹메이커 홈페이지 (소리나루·콤마 스튜디오·건강나루 예약 시 즉시 자동차단/해제)
```

---

## 2. 최초 1회 배포 및 설정 절차 (관리자)

### 2-1. DB 테이블 생성 (SQL 1회 실행)
1. [Supabase Dashboard](https://supabase.com/dashboard/project/cxgozixnyphebskuhyjk) → **SQL Editor** 진입
2. 프로젝트 파일 `supabase/migration_kiosk_api.sql` 전체를 붙여넣고 **Run** 실행
   - `api_keys`, `webhook_endpoints`, `webhook_deliveries` 3개 테이블과 인덱스가 생성됩니다.
   - *(선착순 원자 예약 함수 `supabase/migration_reserve_slot.sql`이 아직 미실행이라면 함께 실행하세요.)*

### 2-2. Edge Function 배포 (1회 실행)
```bash
supabase functions deploy kiosk-api --no-verify-jwt
```
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`(또는 `SERVICE_ROLE_KEY`), `FIREBASE_API_KEY`는 기존 `admin-auth` 배포 환경과 자동 공유됩니다.
- *(선택)* 초기 테스트용 마스터 키나 내부 시크릿을 별도 지정하려면:
  ```bash
  supabase secrets set KIOSK_MASTER_API_KEY="yn_live_원하는비밀키"
  supabase secrets set KIOSK_INTERNAL_SECRET="youthnaroo_secret_token_2026"
  ```

### 2-3. 배포 확인 (헬스체크)
```bash
curl https://cxgozixnyphebskuhyjk.supabase.co/functions/v1/kiosk-api/v1/health
```
정상 응답 예시:
```json
{
  "ok": true,
  "service": "youthnaroo-kiosk-api",
  "version": "1.0.0",
  "nowKst": "2026-12-01T19:15:00+09:00",
  "today": "2026-12-01",
  "currentHour": "19:00",
  "weekId": "2026-W49",
  "dayId": "tue",
  "dayLabel": "화요일"
}
```

### 2-4. 관리자 페이지에서 API 키 발급 & 웹훅 등록
1. `https://space.youthnaroo.or.kr/admin.html` 로그인 → 좌측 메뉴 **[API · 웹훅]** 탭 클릭
2. **API 키 관리**에서 기기별 API 키 발급 (예: `1층 로비 키오스크`, 키오스크 ID `kiosk-1f`)
   - 발급 직후 표시되는 `yn_live_...` 키는 **1회만 표시**되므로 즉시 복사해 키오스크 설정에 저장하세요. (DB에는 SHA-256 해시만 보관됩니다.)
3. **웹훅 엔드포인트**에서 키오스크 수신 서버 URL과 구독 이벤트를 등록하고 **테스트** 버튼으로 `HTTP 200` 응답을 확인합니다.

---

## 3. 인증 및 권한 (Authentication & Scopes)

`/v1/health`를 제외한 모든 엔드포인트는 HTTP 헤더에 API 키를 포함해야 합니다.

```http
X-API-Key: yn_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```
*(또는 `Authorization: Bearer yn_live_...` 형식도 지원)*

| 권한(Scope) | 허용 작업 |
|---|---|
| `read` | 공간 목록, 활동단/동아리 목록, 전체 시간표, 실시간 현황판, 예약 가능 시간, 예약 조회 |
| `reserve` | 현장 예약 생성(`POST /v1/reservations`), 예약 수정/승인(`PATCH /v1/reservations/:id`) |
| `cancel` | 예약 단건/범위 취소(`DELETE /v1/reservations/:id`, `DELETE /v1/reservations`) |
| `checkin` | 키오스크 현장 입실 체크인(`POST /v1/reservations/:id/checkin`) |
| `webhooks` | 웹훅 조회/등록/수정/삭제/테스트 발송/발송 로그 조회 |

- **Rate Limit**: 키별 기본 `120 req/min` (초과 시 `429 RATE_LIMITED`, 응답 헤더 `X-RateLimit-Remaining` 제공)

---

## 4. REST API 레퍼런스

### 4-1. 헬스체크 (인증 불필요)
`GET /v1/health` — 서버 상태 및 현재 KST 날짜·시간·주차 정보 반환.

### 4-2. 공간(실) 및 층 목록 조회
`GET /v1/rooms` (`read`)
```bash
curl -H "X-API-Key: $API_KEY" \
  "https://cxgozixnyphebskuhyjk.supabase.co/functions/v1/kiosk-api/v1/rooms"
```
- 7개 층/구역, 23개 공간(`체육관`, `건강나루`, `소리나루`, `콤마 스튜디오` 등), 관리부서·담당자·홈페이지 연동 여부(`homepageLinked`) 반환.

### 4-3. 활동단 및 홈페이지 동아리 목록 조회
`GET /v1/teams` (`read`)
- 키오스크 예약 화면의 동아리/활동단 선택 드롭다운 구성용 (`teams` + 웹메이커 `homepageCrews` 반환).

### 4-4. 실시간 현황판 조회 (키오스크 대기화면 권장!)
`GET /v1/schedule/now` (`read`)
- 선택 쿼리: `?date=YYYY-MM-DD`, `&floor=지하 1층`, `&room=소리나루`
```bash
curl -H "X-API-Key: $API_KEY" \
  "https://cxgozixnyphebskuhyjk.supabase.co/functions/v1/kiosk-api/v1/schedule/now"
```
응답 예시:
```json
{
  "ok": true,
  "meta": { "date": "2026-12-01", "dayFull": "화요일", "nowKst": "2026-12-01T14:20:00+09:00", "currentHour": "14:00" },
  "summary": { "totalRooms": 23, "availableNow": 14, "occupiedNow": 8, "pendingNow": 1 },
  "rooms": [
    {
      "room": "소리나루",
      "floorLabel": "지하 1층",
      "department": "평생학습팀",
      "currentStatus": "available",
      "currentBooking": null,
      "nextBooking": { "startHour": "16:00", "endHour": "17:00", "title": "드럼 연습교실" },
      "availableHoursToday": ["14:00", "15:00"]
    }
  ]
}
```
> `currentStatus` 값: `available`(지금 비어있음) · `occupied`(사용 중) · `pending`(승인대기) · `holiday`(홈페이지 휴일/휴일시간) · `blocked`(전용시간 차단) · `closed`(운영시간 외)

### 4-5. 일간 전체 시간표 조회
`GET /v1/schedule?date=2026-12-01` (`read`)
- 선택 쿼리: `&room=소리나루` 또는 `&floor=b1`
- 개별 예약 + 월별 구글시트 정규일정 + 수동 고정일정 + 승인대기열 + 전용블록 + 홈페이지 휴일/휴일시간이 **모두 병합된** 09:00~21:00 시간표 반환.

### 4-6. 예약 가능 시간 조회
`GET /v1/availability?date=2026-12-01&room=소리나루` (`read`)
```json
{
  "ok": true,
  "date": "2026-12-01",
  "dayLabel": "화요일",
  "items": [
    {
      "room": "소리나루",
      "floorLabel": "지하 1층",
      "availableHours": ["09:00", "13:00", "14:00", "15:00"],
      "unavailable": [
        { "hour": "10:00", "status": "occupied", "reason": "하모니카" }
      ]
    }
  ]
}
```

### 4-7. 예약 목록 / 단건 조회
- `GET /v1/reservations?date=2026-12-01` (또는 `?from=2026-12-01&to=2026-12-07`, 최대 62일)
  - 필터 옵션: `&room=소리나루`, `&teamId=dahim`, `&status=approved|pending`, `&source=internal|kiosk|webmaker|google_sheets`
- `GET /v1/reservations/:id`

### 4-8. 현장 예약 생성 (단일 / 연속 시간대 원자 예약)
`POST /v1/reservations` (`reserve`)
```bash
curl -X POST \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "date": "2026-12-01",
    "room": "소리나루",
    "startHour": "14:00",
    "endHour": "16:00",
    "teamId": "dahim",
    "teamName": "레브",
    "lessonName": "밴드 합주",
    "applicantName": "김유스",
    "leaderName": "김은태",
    "note": "키오스크 현장 예약",
    "kioskId": "kiosk-1f"
  }' \
  "https://cxgozixnyphebskuhyjk.supabase.co/functions/v1/kiosk-api/v1/reservations"
```
- **자동 처리**: 선착순 충돌 검증 → DB 원자 저장(`reserve_slot`) → 활동로그(`키오스크_예약생성`) → 구글시트 자동 기록(연속시간 병합) → `소리나루`/`콤마 스튜디오`/`건강나루`일 경우 홈페이지 즉시 자동차단 → 웹훅 `reservation.created` 발송.
- **충돌 시 (`HTTP 409 SLOT_CONFLICT`)**:
  ```json
  {
    "ok": false,
    "error": {
      "code": "SLOT_CONFLICT",
      "message": "선택한 시간대에 이미 예약 또는 차단 일정이 있습니다.",
      "details": { "conflicts": [{ "hour": "15:00", "status": "occupied", "reason": "드럼교실" }] }
    }
  }
  ```

### 4-9. 키오스크 현장 입실 체크인
`POST /v1/reservations/:id/checkin` (`checkin` 또는 `reserve`)
```bash
curl -X POST \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"kioskId": "kiosk-1f", "headcount": 4}' \
  "https://cxgozixnyphebskuhyjk.supabase.co/functions/v1/kiosk-api/v1/reservations/1234/checkin"
```
- 예약 댓글/로그에 `[키오스크 입실]` 시각을 기록하고 `reservation.checkin` 웹훅을 발송합니다.

### 4-10. 예약 수정 / 승인
`PATCH /v1/reservations/:id` (`reserve`)
- 수정 가능 필드: `note`, `memo`, `lessonName`, `applicantName`, `leaderName`, `status` (`approved` | `pending`).
- `pending → approved` 변경 시 `reservation.approved`, 그 외 수정 시 `reservation.updated` 웹훅 발송.

### 4-11. 예약 취소 (단건 / 범위)
- **단건 취소**: `DELETE /v1/reservations/:id` (`cancel`) — 선택 바디 `{"reason": "현장 취소"}`
- **범위 취소**: `DELETE /v1/reservations` (`cancel`)
  ```json
  { "date": "2026-12-01", "room": "소리나루", "startHour": "14:00", "endHour": "16:00", "reason": "이용자 취소" }
  ```
- 취소 시 DB 삭제 + 활동로그(`키오스크_예약취소`) + 구글시트 제거 + 홈페이지 자동차단 해제 + `reservation.cancelled` 웹훅 발송이 함께 처리됩니다.

### 4-12. 웹훅 관리 API (`webhooks` 권한)
- `GET /v1/webhooks` — 등록된 웹훅 목록 조회
- `POST /v1/webhooks` — 웹훅 등록 (`{ "name", "url", "events": [...] }`, 시크릿 `whsec_...` 자동 생성)
- `PATCH /v1/webhooks/:id` — 이름/URL/이벤트/활성여부 수정
- `DELETE /v1/webhooks/:id` — 웹훅 삭제
- `POST /v1/webhooks/:id/test` — 즉시 테스트 이벤트(`webhook.test`) 발송
- `GET /v1/webhooks/deliveries?limit=30` — 최근 발송 로그 조회

---

## 5. 웹훅(Webhook) 이벤트 명세 및 서명 검증

### 5-1. 지원 이벤트 목록
| 이벤트명 | 발생 시점 |
|---|---|
| `reservation.created` | 웹·앱·키오스크에서 새 예약 생성 시 |
| `reservation.updated` | 예약 내용(사유/메모/담당자 등) 수정 시 |
| `reservation.approved` | 승인대기 예약이 승인 확정될 때 |
| `reservation.cancelled` | 예약 취소/거절 시 |
| `reservation.checkin` | 키오스크에서 입실 체크인 완료 시 |
| `schedule.changed` | 구글시트 또는 홈페이지(웹메이커) 동기화로 시간표가 갱신될 때 |
| `block.changed` | 휴일·전용공간 차단 설정이 변경될 때 |
| `webhook.test` | 관리자페이지/API에서 테스트 발송 실행 시 |

### 5-2. HTTP 요청 헤더 및 페이로드 형식
```http
POST /your-kiosk-webhook-endpoint HTTP/1.1
Content-Type: application/json; charset=utf-8
User-Agent: Youthnaroo-Webhook/1.0.0
X-Youthnaroo-Event: reservation.created
X-Youthnaroo-Delivery: dlv_9f2a1c4b8e7d6a5c
X-Youthnaroo-Timestamp: 2026-12-01T10:15:30.123Z
X-Youthnaroo-Signature: sha256=<HMAC_SHA256_HEX>
```
```json
{
  "id": "evt_7a9f2d3e...",
  "event": "reservation.created",
  "apiVersion": "1.0.0",
  "timestamp": "2026-12-01T10:15:30.123Z",
  "data": {
    "source": "internal",
    "date": "2026-12-01",
    "room": "소리나루",
    "startHour": "14:00",
    "endHour": "16:00",
    "hours": ["14:00", "15:00"],
    "teamName": "레브"
  }
}
```
- **전송 정책**: 타임아웃 `8초`, `5xx`/네트워크 오류 시 `1회` 자동 재시도(`600ms` 후), 수신 서버는 **3초 이내 `2xx`** 응답을 권장합니다.

### 5-3. HMAC-SHA256 서명 검증 코드 (필수 권장)
서명 원문은 **`${X-Youthnaroo-Timestamp}.${RAW_REQUEST_BODY}`** 입니다.

#### Node.js (Express)
```javascript
import crypto from 'crypto';
import express from 'express';

const app = express();
const WEBHOOK_SECRET = process.env.YOUTHNAROO_WEBHOOK_SECRET; // whsec_...

app.post('/webhooks/youthnaroo', express.raw({ type: 'application/json' }), (req, res) => {
  const timestamp = req.header('X-Youthnaroo-Timestamp') || '';
  const signature = req.header('X-Youthnaroo-Signature') || '';
  const event = req.header('X-Youthnaroo-Event') || '';
  const rawBody = req.body.toString('utf8');

  // 1) 재전송(Replay) 방지: 5분 이내 타임스탬프만 허용
  const ageMs = Math.abs(Date.now() - Date.parse(timestamp));
  if (!Number.isFinite(ageMs) || ageMs > 5 * 60 * 1000) {
    return res.status(401).send('stale timestamp');
  }

  // 2) HMAC-SHA256 검증
  const expected = 'sha256=' + crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return res.status(401).send('invalid signature');
  }

  // 3) 빠르게 200 응답 후 비동기로 키오스크 UI 갱신 (WebSocket / SSE 브로드캐스트)
  const payload = JSON.parse(rawBody);
  res.status(200).json({ received: true });
  handleKioskRefresh(event, payload.data);
});
```

#### Python (FastAPI)
```python
import hmac, hashlib, time
from datetime import datetime
from fastapi import FastAPI, Request, HTTPException

app = FastAPI()
WEBHOOK_SECRET = "whsec_..."

@app.post("/webhooks/youthnaroo")
async def youthnaroo_webhook(request: Request):
    raw_body = (await request.body()).decode("utf-8")
    ts = request.headers.get("X-Youthnaroo-Timestamp", "")
    sig = request.headers.get("X-Youthnaroo-Signature", "")
    event = request.headers.get("X-Youthnaroo-Event", "")

    expected = "sha256=" + hmac.new(
        WEBHOOK_SECRET.encode(), f"{ts}.{raw_body}".encode(), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=401, detail="Invalid signature")

    payload = await request.json()
    # 키오스크 화면에 실시간 갱신 푸시
    print("Received event:", event, payload["data"])
    return {"received": True}
```

#### C# (.NET / WPF·WinForms 키오스크 수신 서버)
```csharp
using System.Security.Cryptography;
using System.Text;

bool VerifySignature(string secret, string timestamp, string rawBody, string headerSig)
{
    using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
    var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}.{rawBody}"));
    var expected = "sha256=" + Convert.ToHexString(hash).ToLowerInvariant();
    return CryptographicOperations.FixedTimeEquals(
        Encoding.UTF8.GetBytes(expected),
        Encoding.UTF8.GetBytes(headerSig ?? "")
    );
}
```

---

## 6. 키오스크 화면별 권장 구현 패턴

1. **대기화면 / 층별 공간 현황판**
   - 초기 로드: `GET /v1/schedule/now` 호출해 층별 실시간 사용 중 / 빈 공간 표시.
   - 실시간 갱신: 키오스크 로컬 백엔드가 웹훅(`reservation.*`, `schedule.changed`)을 받으면 WebSocket/SSE로 키오스크 화면 즉시 갱신.
   - 안전장치(폴백): 네트워크 일시 끊김 대비 **60초 주기** `GET /v1/schedule/now` 폴백 폴링 유지.
   - *참고*: 키오스크에 공인 IP/도메인이 없어 웹훅을 직접 받을 수 없는 환경이라면, Cloudflare Tunnel(`cloudflared`)로 로컬 웹훅 서버를 HTTPS 노출하거나 15~30초 주기 `GET /v1/schedule/now` 폴링을 사용하세요.
2. **현장 즉석 예약 화면**
   - 공간 선택 → `GET /v1/availability?date=YYYY-MM-DD&room=...`로 예약 가능한 시간 버튼만 활성화.
   - 제출 → `POST /v1/reservations` 호출. `409 SLOT_CONFLICT` 반환 시 최신 가용 시간을 다시 불러와 안내.
3. **예약 확인 & 입실 체크인 화면**
   - `GET /v1/reservations?date=YYYY-MM-DD`에서 예약자명/동아리명으로 검색 → 본인 확인 후 `POST /v1/reservations/:id/checkin` 호출 (출입문 제어 연동 시 `reservation.checkin` 웹훅 활용 가능).

---

## 7. 에러 코드표

| HTTP | `error.code` | 설명 |
|---|---|---|
| `400` | `INVALID_DATE` / `INVALID_ROOM` / `INVALID_TIME` / `INVALID_PARAMS` | 요청 파라미터 형식 오류 |
| `401` | `UNAUTHORIZED` | API 키 누락, 폐기, 또는 비활성화 |
| `403` | `FORBIDDEN` | 해당 엔드포인트에 필요한 Scope 권한 없음 |
| `404` | `NOT_FOUND` | 존재하지 않는 예약 ID 또는 경로 |
| `409` | `SLOT_CONFLICT` | 이미 예약/정규수업/휴일/전용차단된 시간대 |
| `429` | `RATE_LIMITED` | 분당 호출 한도 초과 |
| `500` | `INTERNAL_ERROR` | 서버 내부 오류 |
