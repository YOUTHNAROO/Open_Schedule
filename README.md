<div align="center">

<img src="assets/readme/narujigi-logo-horizontal.png" alt="시립마포청소년센터 청소년운영위원회 나루지기 로고" width="720">

# 🏛️ 유스나루 공간 예약 시스템 (`v4.0`)

**서울시립마포청소년센터 유스나루** 활동단 공간 예약 · 청소년 커뮤니티 · Android 앱 · 외부 플랫폼 양방향 연동 플랫폼

🔗 **[space.youthnaroo.or.kr](https://space.youthnaroo.or.kr)** · **[youthnaroo.xyz](https://youthnaroo.xyz)**

<br>

![Version](https://img.shields.io/badge/Version-4.0.0-0D9488?style=flat-square)
![Vanilla JS](https://img.shields.io/badge/Vanilla_JS-ES_Modules-F7DF1E?logo=javascript&logoColor=black)
![Tailwind](https://img.shields.io/badge/Tailwind-CDN-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_·_Realtime-3FCF8E?logo=supabase&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth_·_Firestore_·_FCM-FFCA28?logo=firebase&logoColor=black)
![Deno](https://img.shields.io/badge/Edge_Functions-Deno-000000?logo=deno&logoColor=white)
![Capacitor](https://img.shields.io/badge/Android-Capacitor_6-119EFF?logo=capacitor&logoColor=white)
![OneSignal](https://img.shields.io/badge/Push-OneSignal-E54B4D?logo=onesignal&logoColor=white)
![Google Sheets](https://img.shields.io/badge/Sync-Google_Sheets_AUTO-34A853?logo=googlesheets&logoColor=white)
![REST API](https://img.shields.io/badge/Kiosk-REST_API_·_Webhook-0891B2)

</div>

---

## 직원 시간표 편집기 v2

직원 관리자가 기존 시간표 XLSX를 [직원 공용 원본으로 등록](docs/editor-v2.md#기존-스프레드시트-전체-불러오기)하면 모든 활성 직원이 월별·보조·숨김 탭 전체를 열 수 있습니다. 주간표 셀에도 날짜·담당자·줄바꿈을 포함한 월별 원문을 표시합니다. 미리보기와 신청에는 해당 시간에 연결된 활동을 사용합니다.

직원 가입 시 예약표형과 시트형 중 한 가지를 기본 화면으로 선택합니다. 로그인 후에도 전환할 수 있습니다. 직원이 활동을 입력하면 색이 자동으로 채워집니다. 셀 오른쪽 아래 점을 아래로 끌면 이어진 시간대를 한 번에 신청할 수 있습니다. 월별 시간표에서 주차와 예약 항목도 자동으로 채워집니다. 같은 시간에 여러 신청을 접수하고 교실 담당자가 승인한 한 건을 확정합니다. 초안은 기기에 저장됩니다. [실행 방법과 지원 기능](docs/editor-v2.md) · [플랫폼 도구 설정](public/v2/features.js)

## 📊 한눈에 보기

| | | |
|---|---|---|
| 🧩 **빌드 도구** | 없음 — 순수 ES Modules, HTML 직접 서빙 | `0` 번들러 |
| 📱 **지원 플랫폼** | 웹(PC · 모바일 간편모드) + **Android 네이티브 앱(Capacitor 6)** | `APK / AAB` |
| 🗄️ **데이터베이스** | Supabase(PostgreSQL) + Firebase Firestore 하이브리드 | `2` 종 |
| ⚡ **실시간** | Supabase Realtime + Firestore `onSnapshot` + HMAC 웹훅 | 예약·접속자·알림·키오스크 즉시 반영 |
| 🔐 **서버리스** | Supabase Edge Functions (Deno) | `admin-auth` · `kiosk-api` |
| 🔗 **외부 연동** | **Google Sheets**(23개월 자동) · **웹메이커 홈페이지**(4개 메뉴 양방향) · **현장 키오스크**(REST API + Webhook) · **OneSignal**(Web + FCM) | `4` 종 |
| 💸 **운영비** | 무과금 운영 (Firebase Spark · Supabase Free · Apps Script Free) | 이미지도 base64로 Firestore에 저장 |

---

## 🛠️ Tech Stack

| 분류 | 기술 | 비고 |
|------|------|------|
| **Frontend** | Vanilla JS (ES Modules) · Tailwind CSS (CDN) · Lucide Icons | 빌드/번들 없음 |
| **Mobile App** | **Capacitor 6** (Android `kr.or.youthnaroo.space`) | Release APK / Play Store AAB 서명 빌드 |
| **Auth** | Firebase Authentication (Email/Password) | `username@youthnaroo.local` 규칙 |
| **DB — 예약 · API** | **Supabase** PostgreSQL (`reserve_slot` 원자 예약 RPC) | 사용자·활동단·예약·API 키·웹훅 단일 출처 |
| **DB — 커뮤니티** | **Firebase Firestore** (NoSQL) | 게시판·번개·익명채팅·이미지(base64) |
| **Realtime** | Supabase Realtime(`postgres_changes`) · Firestore `onSnapshot` | 시간표 · 대시보드 · 홈페이지 연동 · 활동로그 실시간 갱신 |
| **Serverless** | Supabase Edge Functions (Deno/TypeScript) | `admin-auth`(계정·푸시) · `kiosk-api`(키오스크 API·웹훅) |
| **Push** | OneSignal Web Push SDK v16 + **Google Android FCM** | 웹 + Android 앱 푸시 통합 |
| **외부연동 — 시트** | Google Apps Script (v4.1) ↔ Google Sheets | 월별 다중 탭 자동동기화 · 병합 셀 · 바탕색 부서 매핑 |
| **외부연동 — 홈페이지** | Google Apps Script ↔ 웹메이커 관리자(Superboard PHP) | 신청내역·동아리·휴일·휴일시간 4개 메뉴 양방향 + 기존 예약 자동차단 |
| **외부연동 — 키오스크** | `kiosk-api` REST API v1 + **HMAC-SHA256 Webhook** | 실시간 현황판 · 현장 예약 · 입실 체크인 · 취소 |
| **Hosting/CDN** | Firebase Hosting → Cloudflare → `space.youthnaroo.or.kr` | |

---

## 🗺️ System Architecture

```mermaid
flowchart TD
    subgraph Client["🌐 클라이언트 (웹 · 모바일 · Android 앱)"]
        A1["📅 예약 앱<br/>index.html · admin.html"]
        A2["💬 커뮤니티 앱<br/>community/*.html"]
        AND["📱 Android 앱<br/>Capacitor 6 + FCM"]
    end

    subgraph Kiosk["🖥️ 현장 키오스크 · 전광판"]
        K1["REST API 호출<br/>X-API-Key"]
        K2["Webhook 수신<br/>HMAC-SHA256"]
    end

    subgraph Firebase["🔥 Firebase"]
        AUTH["Authentication<br/>(공유 세션)"]
        FS["Firestore<br/>커뮤니티·접속자·이미지"]
        FCM["FCM<br/>Android 푸시"]
    end

    subgraph Supabase["🟢 Supabase"]
        PG[("PostgreSQL<br/>reservations · fixed_schedules<br/>api_keys · webhook_endpoints")]
        RT["Realtime<br/>(postgres_changes)"]
        EF1["Edge Function<br/>admin-auth (Deno)"]
        EF2["Edge Function<br/>kiosk-api (Deno)"]
    end

    subgraph External["🔗 외부 연동 (Apps Script v4.1 · OneSignal)"]
        GAS["⚙️ Google Apps Script<br/>실시간 + 10분/1시간 트리거"]
        GS["📊 Google Sheets<br/>월별 시간표 (23개 탭)"]
        WM["🌐 웹메이커 홈페이지<br/>신청·동아리·휴일·휴일시간"]
        OS["🔔 OneSignal<br/>Web Push + FCM"]
    end

    A1 & AND -->|"anon key / RPC"| PG
    A1 & AND -->|"구독"| RT
    A1 & A2 & AND -->|"로그인"| AUTH
    A2 -->|"onSnapshot"| FS
    A1 -->|"idToken"| EF1
    EF1 -->|"Admin SDK"| AUTH
    EF1 -->|"REST"| OS
    OS --> FCM
    K1 -->|"HTTPS /v1/*"| EF2
    EF2 -->|"service_role"| PG
    EF2 -->|"서명 POST"| K2
    A1 & GAS -->|"내부 디스패치"| EF2
    A1 & EF2 -->|"예약·취소 즉시 반영"| GAS
    GAS <-->|"양방향 자동동기화"| GS
    GAS <-->|"4개 메뉴 양방향 + 자동차단"| WM
    GAS <-->|"REST 업서트"| PG
```

---

## 📜 버전 히스토리 (Changelog)

### `v4.0` (2026-11 ~ 2026-12) — 홈페이지 4개 메뉴 양방향 연동 · 키오스크 REST API & 웹훅 구축
- **🌐 웹메이커 홈페이지(`youthnaroo2605.webmaker21.kr`) 4개 메뉴 완전 양방향 연동**
  - **신청내역관리(`custom_reservation`)**: 홈페이지 `신청대기` · `신청완료` 예약을 예약시스템 시간표와 **구글 스프레드시트**에 자동 반영, `신청취소` 및 삭제 건은 **활동 로그(`홈페이지_예약취소`)**에 자동 기록
  - **예약시스템 기존 예약 → 홈페이지 자동 차단(`custom_holiday_time`)**: 우리 예약시스템·구글시트 정규 수업이 이미 잡힌 `소리나루` · `콤마 스튜디오` · `건강나루` 시간대를 홈페이지 `휴일시간관리`에 `[예약됨]`으로 자동 등록해 중복 예약을 원천 차단 (`다힘` 오픈 전용시간은 제외, 플랫폼 예약·취소 시 **즉시 2~3초 내** 반영 + **10분 주기** 전체 동기화)
  - **동아리명(`custom_crew`) · 휴일관리(`custom_holiday`) · 휴일시간관리(`custom_holiday_time`)**: 관리자 페이지 **[홈페이지 연동]** 탭에서 4개 메뉴 조회·등록·수정·삭제를 양방향 제어, 등록된 휴일·수동 휴일시간은 유스나루 시간표(PC/모바일 간편모드)에도 `🚫 휴일` 카드로 표시
  - **관리자페이지 실시간 자동 갱신**: 대시보드에 더해 **홈페이지 연동**(`webmaker_sync_state`)과 **활동 로그**(`activity_logs`) 탭도 Supabase Realtime으로 자동 새로고침
- **🖥️ 키오스크 전용 REST API (`v1`) & 실시간 웹훅(Webhook) 시스템 구축**
  - **Supabase Edge Function `kiosk-api` 배포** (`supabase/functions/kiosk-api/index.ts`, `--no-verify-jwt`)
  - **DB 스키마 추가** (`supabase/migration_kiosk_api.sql`): `api_keys`(SHA-256 해시 저장), `webhook_endpoints`, `webhook_deliveries`
  - **REST API 엔드포인트**: `/v1/health`, `/v1/rooms`, `/v1/teams`, `/v1/schedule/now`(대기화면 현황판), `/v1/schedule`, `/v1/availability`, `/v1/reservations`(조회·선착순 원자 생성·수정·단건/범위 취소), `/v1/reservations/:id/checkin`(현장 입실 체크인), `/v1/webhooks` 관리·테스트 발송
  - **HMAC-SHA256 서명 웹훅**: 웹·Android 앱·Google Sheets·웹메이커 홈페이지·타 키오스크에서 발생한 예약 변동(`reservation.created/updated/approved/cancelled/checkin`, `schedule.changed`)을 등록된 키오스크 서버로 즉시 푸시(8초 타임아웃, 5xx 1회 재시도)
  - **관리자 페이지 [API · 웹훅] 탭**: API 키 발급(1회 원문 표시)·권한(Scope) 설정·중지/폐기, 웹훅 등록·시크릿 복사·테스트 Ping·발송 로그 조회
  - **연동 문서 & 표준 스펙 제공**: [`KIOSK_API_WEBHOOK_GUIDE.md`](KIOSK_API_WEBHOOK_GUIDE.md) (Node.js · Python · C# 서명 검증 코드 포함) · [`docs/kiosk-openapi.yaml`](docs/kiosk-openapi.yaml) (OpenAPI 3.0.3)

### `v3.5` (2026-11) — Android 네이티브 앱(Capacitor 6) · Google Sheets 다중 월 자동동기화 · 접속자 고도화
- **📱 Android 네이티브 앱 구축 (`kr.or.youthnaroo.space`)**
  - **Capacitor 6** 기반 Android 프로젝트 구성 (`android/`, `capacitor.config.json`, `scripts/build-android.sh`, [`ANDROID_SETUP_GUIDE.md`](ANDROID_SETUP_GUIDE.md))
  - **Firebase Android + OneSignal FCM 연동**: `google-services.json` 및 Release/Debug SHA 인증서 등록, OneSignal Google Android(FCM) 활성화, 커스텀 브리지 `OneSignalPushPlugin.java` 및 `MainActivity.java` 딥링크/커뮤니티 경로 보정
  - **Release 서명 키스토어** 구성 및 배포용 `app-release.apk` / Play Store `app-release.aab` 빌드 체계 구축
- **📊 Google Sheets 다중 월 양방향 자동동기화 대개편 (`Apps Script v3.3` + `sheet-parser.js`)**
  - `2025년 1월 ~ 2026년 11월` **23개 월별 시트** 전체 스냅샷(`app_settings['sheet_month_YYYY-MM']`) 반영 — 과거·미래 월 이동 시 해당 월의 정규 시간표 정확 표시
  - 고급 셀 파싱: 월~금 공통 정규일정 / 단일·복수·한글·N주차 날짜 예약 / 하단 `(이름)` 및 직원명 자동 추출(`leader_name`) / 셀 바탕색 기반 관리 부서 자동 매핑(빈 색상 셀 포함) / `방카` → `방과후아카데미` / 가로 병합 셀 내 교실명(`신나루`·`빛나루`) 자동 분리
  - **플랫폼 → 시트 기록 고도화**: 주차별 날짜 블록 포맷(`12/1(화) / 내용 / 10~11시 / (정담)`), 연속 시간대 예약 시 **안전한 세로 셀 병합** 및 취소 시 2행 격자 복원
  - **동기화 5배 고속화 & 완전 자동화**: `getMergedRanges()` 1회 통합, `CacheService`, `week_id=in.(...)` 일괄 보호 조회, 500행 배치 업서트, `onSheetEdit`·`onSheetChange`·매시간 `scheduledAutoSync` 트리거 설치
  - 시간표 행 높이 늘어짐 버그 수정(`render.js` 균일 `62px` 행 높이 + `line-clamp`)
- **🟢 실시간 접속자(Presence) 개선 (`presence.js` · `community-data.js` · `firestore.rules`)**
  - 탭/기기별 고유 세션 ID(`${userId}__${rand}`) + `keepalive` 이탈 삭제 + `await setupPresence()` 적용으로 **새로고침 시 `0명` 표시 버그 해결**
  - **동일 아이디 다중 접속** 지원 (`(현재 기기)` / `(다중)` 구분) 및 접속자 팝업 각 항목 하단 **IP 주소 실시간 표시**

### `v3.0` (2026-08 ~ 2026-10) — 모바일 간편모드 · 연합활동 · 선착순 원자 예약 · 데모 모드
- **선착순 원자 예약 (`supabase/migration_reserve_slot.sql`)**: DB 유니크 인덱스 + `pg_advisory_xact_lock` 기반 `reserve_slot(jsonb)` RPC로 동시 클릭 중복 예약 원천 차단
- **범위 예약 선택/전체 취소 & 담당자별 블록 분리**: 연속 예약 중 원하는 시간대만 골라 취소 가능, 담당자/신청자가 다르면 같은 활동단이라도 카드 분리
- **모바일 간편모드 & 교실 즐겨찾기**: 모바일 4단계 간편 예약(교실 → 날짜 → 시간 → 입력), 즐겨찾기 교실 상단 고정 및 동적 표 폭 계산
- **연합활동(다중 동아리) & 하위부서 예약**: 주최 + 참여 동아리 다중 선택, 하위부서별 예약 표시, 예약사유/메모 분리, 외부 예약 잠금
- **런타임 운영 스위치 & 다중 신청 대기열**: 관리자 페이지에서 예약 승인 절차 및 초대코드 필수 여부를 코드 수정 없이 실시간 On/Off, 일괄 승인 지원
- **체험용 데모 모드 (`public/demo/`)**: 로그인 없이 예약·커뮤니티·관리자 화면을 체험할 수 있는 인터랙티브 데모 추가

### `v2.5` (2026-06 ~ 2026-07) — Supabase 전면 마이그레이션 · 청소년 커뮤니티 · Edge Function 도입
- **Firebase Firestore → Supabase PostgreSQL 전면 마이그레이션**: 예약·사용자·활동단·초대코드·알림·로그인/활동 로그·아카이브를 Supabase로 이관하고 Realtime 구독 전환
- **Supabase Edge Function (`admin-auth`) 도입**: Firebase Auth 계정 완전 삭제, 관리자 비밀번호 재설정, 삭제 계정 재가입(`reclaimDormantAccount`), OneSignal 서버 측 푸시 발송(`sendPush`), 고아 계정 정리
- **청소년 커뮤니티 플랫폼 구축 (`public/community/`)**: 익명/실명 게시판, 좋아요·댓글·스크랩·신고, 번개 모임, 1:1 랜덤 익명채팅(읽음 확인 · 30초 내 수정/삭제), WebP 압축 base64 이미지 저장(Firebase Storage 무과금), 전 페이지 실시간 접속자 배지
- **자체 디자인 UI & UX 안정화**: 모든 `<select>` 커스텀 드롭다운 위젯화, 한국어 알림 권한 모달, 모바일/데스크톱 스크롤 잠금 버그 전수 수정, 레거시 계정 첫 로그인 자동 이관

### `v2.0` (2026-05 ~ 2026-06) — 관리자 페이지 개편 · Google Sheets 초기 연동 · 알림/초대코드
- **Google Sheets 초기 연동**: Apps Script 웹 앱을 통한 예약 → 스프레드시트 기록 및 시트 취소선(`예약중`) 파싱 도입
- **관리자 페이지 전면 개편 (`admin.html`)**: 대시보드, 사용자/활동단 관리, 초대코드 일괄 생성(최대 50개), 전용 시간대 블록(`room_blocks`), 활동 로그 및 주간 아카이브
- **알림 · 접속자 · 보안**: OneSignal 웹 푸시 연동, 일반 사용자 승인 대기 흐름, 접속 중 배지 클릭 시 접속자 목록 팝업, `env.js` 환경변수 분리

### `v1.0` (2026-05) — 유스나루 공간 예약 시스템 초기 출시
- 서울시립마포청소년센터 23개 공간(7개 층/구역) 주간 시간표 실시간 예약 시스템 구축
- Firebase Authentication + Firestore 기반 활동단별 공간 예약 · 고정 일정 · 주간 리셋
- Firebase Hosting + GitHub Actions 자동 배포 파이프라인 구성

---

## 🧱 두 개의 앱 + 외부 연동

```mermaid
flowchart TB
    subgraph RSV["📅 예약 시스템 · Supabase + Android"]
        direction LR
        R1["주간 시간표<br/>선착순 원자 예약"]
        R2["모바일 간편모드<br/>즐겨찾기 · 연합활동"]
        R3["구글시트 23개월<br/>양방향 자동동기화"]
        R4["웹메이커 홈페이지<br/>4개 메뉴 + 자동차단"]
        R5["키오스크 REST API<br/>HMAC 웹훅 · 체크인"]
        R1 --- R2 --- R3 --- R4 --- R5
    end
    subgraph COM["💬 커뮤니티 · Firestore"]
        direction LR
        C1["익명/실명 게시판<br/>좋아요 · 댓글"]
        C2["번개 모임<br/>1:1 익명채팅"]
        C3["다중 접속자 수<br/>인앱 · 푸시 알림"]
        C4["이미지 base64 저장<br/>(무과금)"]
        C1 --- C2 --- C3 --- C4
    end
    RSV ~~~ COM
```

---

## 🗃️ 데이터 모델

<table>
<tr><th>🟢 Supabase (PostgreSQL) — 예약 · 연동 · API</th><th>🔥 Firestore — 커뮤니티 · 기타</th></tr>
<tr><td valign="top">

```text
app_users            사용자 프로필·권한·즐겨찾기
teams                활동단 (+ dept_config 부서)
reservations         예약 (week_id·day_id·key 유니크)
reservation_requests 다중 승인 대기열
fixed_schedules      고정 일정
room_blocks          전용 시간대 잠금
app_settings         런타임 설정·월별시트·홈페이지 동기화 스냅샷
invite_codes         초대코드 (meta)
notifications        인앱 알림
active_sessions      다중 접속 세션 + IP
login_logs           로그인 로그
activity_logs        활동 로그 (플랫폼·홈페이지·키오스크)
archive              주간 리셋 보관
api_keys             키오스크 API 키 (SHA-256 해시)
webhook_endpoints    웹훅 구독 URL·HMAC 시크릿
webhook_deliveries   웹훅 발송 이력·응답코드·소요시간
```

</td><td valign="top">

```text
community_posts/{id}          게시글
  └ comments / images / reports  댓글·이미지(base64)·신고
community_boards              게시판 정의
community_meetups             번개 모임
chat_rooms/{id}/messages      1:1 익명채팅 (+ chat_queue 매칭)
community_presence            커뮤니티 다중 접속자 세션
notifications/{uid}/items     커뮤니티 알림
community_index / _reviews    개인 색인 · 활동 리뷰
system_settings               시트 연동 설정 (레거시 미러)
contributors                  기여자
user_recovery                 비밀번호 찾기 (레거시)
```

</td></tr>
</table>

---

## 📂 폴더 · 모듈 구조

```text
public/
├── index.html               예약 앱 (사용자 · 모바일 간편모드)
├── admin.html               관리자 (대시보드·사용자·시트·홈페이지·API/웹훅)
├── env.js                   실제 키 — gitignore, 모듈보다 먼저 로드
├── env.example.js           키 템플릿
├── google-apps-script.js    Google Sheets + 웹메이커 홈페이지 양방향 Apps Script v4.1
├── demo/                    체험용 데모 (예약 · 커뮤니티 · 관리자)
├── js/                      예약 앱 ES 모듈
│   ├── app.js · auth.js · firebase.js · supabase.js
│   ├── data.js · reservations.js · render.js · simple.js · favorites.js
│   ├── presence.js          다중 접속자 · IP 표시
│   ├── sheets.js · sheet-parser.js   구글 시트 연동 · 고급 파서
│   ├── webhooks.js          키오스크 웹훅 실시간 디스패치
│   ├── notifications.js · push.js    인앱 알림 · OneSignal(Web + Android)
│   └── custom-select.js · sidebar.js · mobile.js · utils · ui · state …
└── community/               커뮤니티 앱 (home · board · meetup · chat · profile …)

supabase/
├── functions/
│   ├── admin-auth/index.ts  계정 관리 · 푸시 · 고아정리 Edge Function (Deno)
│   └── kiosk-api/index.ts   키오스크 REST API v1 + HMAC 웹훅 발송 엔진 (Deno)
├── migration_community.sql
├── migration_reserve_slot.sql
└── migration_kiosk_api.sql

android/                     Capacitor 6 Android 네이티브 프로젝트 (APK / AAB)
docs/kiosk-openapi.yaml      키오스크 API OpenAPI 3.0.3 스펙
KIOSK_API_WEBHOOK_GUIDE.md   키오스크 API · 웹훅 연동 가이드 (Node/Python/C#)
ANDROID_SETUP_GUIDE.md       Android 앱 빌드 · FCM · 서명 가이드
APPS_SCRIPT_SETUP_GUIDE.md   Google Apps Script 설정 가이드
```

---

## 🔐 Supabase Edge Functions (Deno)

### 1) `admin-auth` — 계정 · 푸시 서버 함수
| 액션 | 설명 | 권한 |
|------|------|------|
| `deleteUser` | Firebase Auth 계정 완전 삭제 | 최고관리자 |
| `setPassword` | 타 사용자 비밀번호 재설정 | 관리자 |
| `reclaimDormantAccount` | 삭제 계정 재가입 (유효 초대코드 검증) | 공개(가드) |
| `lookupUserByEmail` | 잔존 Auth 계정 UID 조회 | 관리자 |
| `sendPush` | OneSignal 푸시 발송 (REST 키 서버 보관) | 로그인 사용자 |
| `listOrphans` / `purgeOrphans` | 고아 Auth 계정 조회/정리 | 최고관리자 |

### 2) `kiosk-api` — 키오스크 REST API v1 · 웹훅 엔진
| 엔드포인트 | 설명 | 권한(Scope) |
|---|---|---|
| `GET /v1/health` | 서버 상태 · 현재 KST 시각/주차 | 공개 |
| `GET /v1/rooms` · `GET /v1/teams` | 23개 공간 · 활동단/동아리 목록 | `read` |
| `GET /v1/schedule/now` · `GET /v1/schedule` | 실시간 현황판 · 일간 통합 시간표 | `read` |
| `GET /v1/availability` | 날짜/공간별 예약 가능 시간 조회 | `read` |
| `GET/POST/PATCH/DELETE /v1/reservations` | 예약 조회 · 원자 생성 · 수정 · 단건/범위 취소 | `read` / `reserve` / `cancel` |
| `POST /v1/reservations/:id/checkin` | 키오스크 현장 입실 체크인 | `checkin` |
| `GET/POST/PATCH/DELETE /v1/webhooks` | 웹훅 등록 · 테스트 발송 · 발송 로그 조회 | `webhooks` |

> 자세한 연동 방법과 HMAC-SHA256 서명 검증 예제는 [`KIOSK_API_WEBHOOK_GUIDE.md`](KIOSK_API_WEBHOOK_GUIDE.md) 및 [`docs/kiosk-openapi.yaml`](docs/kiosk-openapi.yaml)을 참고하세요.

---

## 🚀 로컬 실행 & 배포

```bash
# 1) 환경 변수 준비
cp public/env.example.js public/env.js   # Firebase·Supabase·OneSignal 키 입력

# 2) 로컬 서버 (정적 서빙)
npx serve public

# 3) 웹 & Firestore 규칙 배포 (※ npm run deploy 대신 아래 명령어 사용)
firebase deploy --only hosting,firestore:rules

# 4) Supabase Edge Functions 배포
supabase functions deploy admin-auth --no-verify-jwt
supabase functions deploy kiosk-api --no-verify-jwt

# 5) Android 앱 빌드 (Capacitor 6)
npm run android:sync
npm run android:release-apk   # Release APK
npm run android:aab           # Play Store AAB
```

> ⚠️ 모든 HTML 진입점은 `env.js`를 ES 모듈보다 **먼저** 로드해야 합니다(`supabase.js`가 `window.ENV` 의존). `public/env.js`, `android/keystore.properties`, `android/app/google-services.json`, `android/app/*.jks`는 gitignore로 보호됩니다.

---

## 👥 기여자

<table>
  <tr>
    <td align="center" width="150">
      <img src="photos/yeowon.jpeg" width="80" height="80" style="border-radius:50%;object-fit:cover;" alt="박여원"><br>
      <b>박여원</b><br>
      <sub>기획, 운영</sub>
    </td>
    <td align="center" width="150">
      <img src="photos/chaeyeon.jpeg" width="80" height="80" style="border-radius:50%;object-fit:cover;" alt="우채연"><br>
      <b>우채연</b><br>
      <sub>기획, 디자인</sub>
    </td>
    <td align="center" width="150">
      <img src="photos/eunseon.jpeg" width="80" height="80" style="border-radius:50%;object-fit:cover;" alt="조은선"><br>
      <b>조은선</b><br>
      <sub>운영, 피드백</sub>
    </td>
    <td align="center" width="150">
      <img src="photos/minwoo.jpg" width="80" height="80" style="border-radius:50%;object-fit:cover;" alt="조민우"><br>
      <b>조민우</b><br>
      <sub>개발, 디자인</sub>
    </td>
  </tr>
</table>

---

<div align="center">

© 2026 시립마포청소년센터 청소년운영위원회 '나루지기'

</div>
