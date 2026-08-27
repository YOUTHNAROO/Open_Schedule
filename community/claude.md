# youthnaroo.xyz 커뮤니티 통합 가이드라인 (기획 · 디자인 · Firebase 아키텍처)

본 문서는 youthnaroo.xyz 서비스의 유저 리텐션(Retention) 극대화를 위한 커뮤니티 기능 기획, UI/UX 디자인 가이드라인, 그리고 **현재 운영 중인 Firebase 스택을 확장**해 안정적이고 무과금에 가깝게 구현하기 위한 아키텍처를 담고 있습니다.

> ⚠️ 이 문서는 AI 에이전트의 프로젝트 지침서이기도 합니다. 따라서 **실제 코드베이스의 스택(아래 §0)을 전제로** 작성되었습니다. 외부 SaaS 스택(Next.js/NestJS/PostgreSQL/S3/Redis 등)을 새로 도입하지 마십시오 — 별도 합의가 없는 한 모든 커뮤니티 기능은 기존 Firebase 스택 위에 구현합니다.

---

## 0. 실제 프로젝트 스택 (Source of Truth)

본체 youthnaroo 공간 예약 시스템의 현재 스택입니다. 커뮤니티 기능은 이 위에 얹습니다.

| 분류 | 기술 |
|------|------|
| Frontend | Vanilla JS (ES Modules), Tailwind CSS **CDN** — 빌드 단계 없음, 단일 `public/index.html` |
| Database | Firebase **Firestore** (NoSQL, `onSnapshot` 실시간 구독) |
| Auth | Firebase **Authentication** (Email/Password) |
| Storage | Firebase **Storage** (`firebase.json`에 버킷 `youthnarooschedule.firebasestorage.app` + `storage.rules` 이미 구성됨) |
| Server logic | **Cloud Functions** (보안·권한·모더레이션이 필요한 곳에만) + Google Apps Script(시트 동기화) |
| Hosting | Firebase Hosting + Cloudflare (youthnaroo.xyz) |
| Push | OneSignal Web Push SDK v16 |
| 보안 규칙 | `firestore.rules`, `storage.rules` |

핵심 원칙:
- **클라이언트 직접 접근이 기본.** 서버 로직(Cloud Functions)은 보안상 클라이언트를 신뢰할 수 없는 경우(익명 작성자 마스킹, De-anonymize, 신고 집계, 레이트 리밋)에만 추가합니다.
- 빌드 도구를 도입하지 않습니다. 커뮤니티 UI도 기존처럼 ESM + Tailwind CDN으로 작성합니다.
- 기존 Firestore 컬렉션 네이밍 관습을 따릅니다: `reservations/{weekId}/{day}/{key}`, `users/{uid}`, `teams/{docId}`, `room_blocks/{docId}`, `notifications/{uid}/items/{docId}`, `audit_logs/{docId}`.

---

## 1. 커뮤니티 핵심 기능 (Everytime-like + Timetable Integration)

### 1.1. 컨텍스트 유지형 익명성 (Contextual Anonymity)

단순 무차별 익명이 아닌, 하나의 포스트 컨텍스트 안에서 대화 흐름을 추적할 수 있는 구조.

- **포스트 기준 고유 익명 ID:** 작성자는 항상 '작성자'로 고정. 댓글 작성자는 해당 포스트 내에서 `익명 1`, `익명 2` … 순차 ID를 부여.
- **익명/닉네임 하이브리드:** 글 작성 시 [익명] 또는 [활동용 닉네임] 중 선택.
- **관리자 전용 작성자 식별(Admin Bypass):** 일반 유저에게는 완벽한 익명이되, 어뷰징·법적 대응을 위해 관리자(`role === 'ADMIN'`)는 실제 작성자를 확인 가능. 단, DB 무결성을 깨지 않고 **서버 레이어(Cloud Functions)에서 권한 기반으로 마스킹/해제**합니다(§5 참조).

### 1.2. 페이스북 스타일 미디어 포스팅 (Text + Photo)

- **멀티 이미지 업로드:** 포스트당 최대 10장.
- **반응형 이미지 그리드:** 첨부 장수(1·2·3·4·5+장)에 따라 유동 그리드(§3.2).
- **텍스트 더보기:** 본문이 길면 5줄까지 노출 후 '더 보기'.

### 1.3. 시간표 연동형 특화 피쳐 (Killer Feature)

시간표 앱이라는 정체성을 활용해 에브리타임과 차별화.

- **동일 활동/클래스 채널(Auto-Joined Boards):** 내 시간표에 특정 활동을 등록하면 해당 수강생 전용 히든 게시판 자동 활성화.
- **공강 시간 동적 매칭(Spontaneous Meetups):** 시간표 데이터를 분석해 빈 시간이 겹치는 인근 유저끼리 소규모 모임 제안 번개 탭.
- **강의/활동 리뷰 마켓:** 시간표에 등록된 활동별 평점·익명 후기 아카이빙.

---

## 2. UI/UX 및 디자인 가이드라인

### 2.1. 익명 상태 인지 및 실수 방지 (De-anonymization Prevention)

'실수로 본명/닉네임 노출'을 막기 위한 강한 시각적 장치.

| 상태 | 배경 | 아바타 | 테두리/뱃지 |
|------|------|--------|------------|
| 닉네임 모드 | `#FFFFFF` / `#1A1A1A` | 커스텀 프로필 아바타 | 그레이 보더, 닉네임 뱃지 |
| 익명 모드 | `#F9FAFB`(미세 틴트) | 가면/유령 기본 일러스트 | `#6366F1` 보더 강조, "익명 활성화" 토글 뱃지 |

**이중 검증(Double-Confirmation):** 닉네임↔익명 전환 후 작성 완료 클릭 시 *"현재 [익명] 상태로 업로드됩니다. 계속하시겠습니까?"* 토글 확인 툴팁 노출.

### 2.2. 페이스북 스타일 피드 카드 레이아웃 (Media & Auto-Grid)

이미지 개수별 레이아웃(Tailwind CDN 유틸 클래스):

- **1장:** 원본 비율 보존, `max-h-[450px]`, `object-cover`.
- **2장:** `grid-cols-2`, 절반 병렬 배치.
- **3장:** 좌측 큰 이미지 1 + 우측 상하 분할 2.
- **4장:** 좌측 큰 이미지 1 + 우측 3등분.
- **5장 이상:** 4장 그리드 유지 + 마지막 우하단에 `+N` 블러 오버레이.

**미디어 업로드 컴포넌트:** 드래그앤드롭/카메라 아이콘 → 로컬 브라우저에서 즉시 경량 압축(**WebP 변환**) → 업로드 대기 + 프리뷰 캐러셀 렌더. (실제 업로드는 §4 Firebase Storage)

### 2.3. 디자인 토큰 (Design Tokens)

Tailwind CDN의 임의값/유틸 클래스로 적용. 별도 디자인 시스템 라이브러리는 도입하지 않습니다.

**컬러**
```
Primary Brand     #4F46E5 (Indigo 600)
Anonymous State   #6366F1 (Indigo 500)
Alert / Danger    #EF4444 (Red 500)
```
- Bg-Main: `#FFFFFF` / `#0F172A`(Slate 900)
- Bg-Secondary: `#F8FAFC`(Slate 50) / `#1E293B`(Slate 800)
- Bg-Anonymous-Active: `#EEF2FF`(Indigo 50) / `#1E1B4B`(Indigo 950)
- Text-Primary: `#0F172A` / `#F8FAFC` · Text-Secondary: `#475569` / `#94A3B8` · Text-Muted: `#94A3B8` / `#475569`

**타이포그래피**
- 제목: 16px / 700 / line-height 1.5
- 본문 프리뷰: 14px / 400 / 1.6
- 메타데이터: 11px / 500 / 1

**마이크로 인터랙션 — 익명 토글:** 스위치를 익명으로 토글하는 순간 작성창 하단 보더가 `#6366F1`로 페이드인(`transition-all duration-300`), 아바타가 가면 아이콘으로 즉시 변경, "안전한 익명 글쓰기 활성화됨" 슬라이드 툴팁이 2초 후 사라짐.

**반응형 레이아웃:** 데스크톱(≥1024px)은 좌 캘린더 위젯 : 우 커뮤니티 피드 = 45:55 분할. 모바일은 하단 탭바(내 시간표 / 커뮤니티)로 전환.

---

## 3. Firebase 아키텍처 (확장 토폴로지)

```
                +------------------------------------------+
                |   Browser: Vanilla JS SPA (index.html)   |
                |        Tailwind CDN, Firebase ESM SDK     |
                +----+-------------+-------------+----------+
                     |             |             |
        Firestore SDK|   Storage   |   Functions | (callable / HTTPS)
        (onSnapshot) |  uploadBytes|   - 익명 마스킹/De-anon
                     |             |   - 신고 집계/자동 블라인드
                     v             v   - 레이트 리밋(2차 방어선)
            +--------+----+  +-----+------+  +---------------+
            | Firestore   |  | Firebase   |  | Cloud         |
            | (+ rules)   |  | Storage    |  | Functions     |
            +-------------+  | (+ rules)  |  +-------+-------+
                             +------------+          |
                                                     v  Slack webhook 등
```

- **읽기/쓰기 기본 경로:** 클라이언트 → Firestore 직접(`onSnapshot`, `addDoc`). 보안 규칙으로 권한 제어.
- **신뢰 불가 경로만 Functions 경유:** 익명 작성자 식별값 보호·조회, 신고 집계·자동 블라인드, 1차 통과 후 2차 레이트 리밋.
- **이미지:** 클라이언트 → Firebase Storage 직접 업로드(`uploadBytes`) → 다운로드 URL을 Firestore 문서에 저장(§4).

### 3.1. Firestore 데이터 모델

기존 네이밍 관습(`{collection}/{docId}`, 서브컬렉션)을 따릅니다.

```
community_posts/{postId}
  - title, content
  - isAnonymous: bool
  - authorNickname: string        # 닉네임 모드일 때만 채움(공개 안전 필드)
  - status: 'ACTIVE' | 'BLINDED'
  - reportCount: number
  - imagePaths: string[]          # Storage 경로 (다운로드 URL은 클라가 생성)
  - boardId: string | null        # 활동/클래스 채널(§1.3)
  - createdAt: serverTimestamp

community_posts/{postId}/comments/{commentId}
  - content, isAnonymous
  - anonymousNum: number          # 포스트 내 익명 일련번호 (익명 1, 2 …)
  - status, createdAt

community_posts/{postId}/_private/author   # 보안 규칙으로 클라 read 차단
  - authorUid: string             # 실제 작성자. ADMIN De-anon은 Functions로만 노출
  # 댓글 작성자 매핑도 동일 패턴의 보호 경로에 저장

post_reports/{reportId}           # 신고 (postId, reporterUid, reason, createdAt)
community_reviews/{activityId}/items/{reviewId}   # §1.3 강의/활동 리뷰
```

> **핵심 함정:** Firestore 보안 규칙은 "읽을 수 있는 문서의 특정 필드만 조건부로 가린다"가 어렵습니다(문서 단위 read 허용/거부). 따라서 익명 작성자의 실제 식별값은 **공개 문서 안에 넣지 말고**, 규칙으로 클라이언트 read를 막은 별도 경로(`_private/author` 서브문서 또는 보호 컬렉션)에 격리합니다. 공개 문서에는 마스킹된 표현(`익명`, `익명 N`)만 둡니다.

---

## 4. 이미지 업로드 (Firebase Storage)

S3 Presigned URL 발급 서버는 **불필요**합니다. `firebase.json`에 버킷·`storage.rules`가 이미 구성돼 있으므로 SDK로 직접 업로드하고 규칙으로 통제합니다.

흐름:
1. 클라이언트가 로컬에서 WebP 압축(§2.2) 후 `community/{uid}/{postId}/{uuid}.webp` 경로로 `uploadBytes`.
2. 업로드 성공 → `getDownloadURL` 또는 경로를 `community_posts.imagePaths`에 기록.
3. 게시글 문서 생성/수정.

`storage.rules` 권장 제약:
- 인증된 사용자만 쓰기(`request.auth != null`), 본인 `uid` 경로에만 쓰기.
- `request.resource.size < 5 * 1024 * 1024`, `contentType.matches('image/.*')`로 용량·타입 제한.

---

## 5. 익명성 & 권한 아키텍처 (Cloud Functions + Security Rules)

일반 유저에게는 완전한 익명, 관리자에게는 역추적 가능 — 이 비대칭을 Firestore 규칙 + Cloud Functions로 구현합니다.

- **마스킹(읽기):** 공개 `community_posts`/`comments` 문서에는 식별값이 없습니다(§3.1). 따라서 일반 클라이언트가 그대로 읽어도 익명이 보장됩니다. 닉네임 모드 글은 `authorNickname`만 공개.
- **De-anonymize(관리자):** `_private/author` 경로는 보안 규칙으로 **모든 클라이언트 read 거부**. 관리자가 작성자를 확인할 때는 **callable Cloud Function**(`getPostAuthor`)을 호출 — 함수 내부에서 `request.auth.token.role === 'ADMIN'` 또는 커스텀 클레임을 검증한 뒤에만 실제 `authorUid`/프로필 반환.
- **감사 로그(필수):** 관리자가 De-anonymize할 때마다 동일 함수가 **기존 `audit_logs` 컬렉션**에 `{ adminUid, targetPostId, viewedAt, reason }`을 기록합니다. 이 로그는 규칙상 클라이언트가 수정/삭제 불가(Write-once)로 둡니다. → 관리자의 사적 악용 방지.

권한 구분(`role`)은 `users/{uid}.role` 또는 Auth 커스텀 클레임으로 관리하며, 본체 예약 시스템의 ADMIN 판정 방식과 일치시킵니다.

---

## 6. 어뷰징 방지 및 모더레이션

- **레이트 리밋:** 1차 방어선은 **Firebase App Check**(앱 무결성 검증, 봇/스크립트 차단). 2차로 글/댓글 쓰기를 Cloud Function 경유로 두고 함수 내에서 Firestore 카운터(슬라이딩 윈도우 유사)로 도배 차단. 단순 초기 단계에서는 App Check + 규칙상 작성 빈도 제한만으로도 충분합니다.
- **신고 누적 자동 블라인드:** `post_reports`에 신고가 쌓이면 **Functions 트리거**(`onDocumentCreated`)가 `community_posts.reportCount`를 증가시키고, **5회 이상**이면 `status`를 `ACTIVE → BLINDED`로 전환해 노출 차단.
- **Slack 알림:** 블라인드 발생 시 Functions에서 Slack incoming webhook 호출 → 관리자 콘솔 즉시 제어.

---

## 7. 추가 제안 기능 (유스나루 특화 고도화)

- **7.1 일회성 익명 "공강 번개채팅":** 시간표상 빈 시간이 겹치는 유저끼리 1:1 익명 랜덤 매칭(Firestore 실시간 + Functions 매칭).
- **7.2 활동/클래스 강의평가 "익명 블랙마켓":** 수업·대외활동의 난이도·로드율·가성비를 별점(5점)+텍스트로 기록하는 독립 게시판(`community_reviews`). 다음 시즌 시간표를 짤 때 반드시 들어와야 하는 킬러 콘텐츠.
- **7.3 뽀모도로식 "스터디 실시간 모니터링":** '공부하기' 버튼 → 같은 시간대 동료 타이머 가동 수를 실시간 현황판(Firestore 카운터)에 표시. 소속감·피어 프레셔.
- **7.4 시간표 자랑 & 빌런 콘테스트:** 기상천외한 시간표를 전용 템플릿에 얹어 피드 업로드 + 공감 투표. 외부 SNS 오가닉 공유 유도.
- **7.5 실시간 시간대별 익명 팝업 스레드:** 특정 시간대 대규모 공통 세션 가동 중 익명 한 줄 의견 단기 스레드. 동시 접속(DAU/Concurrent) 증대.

---

## 8. 무과금(Zero-Cost) 운영 메모

별도 인프라 도입 없이 **현재 Firebase 무료 티어**로 출발합니다(MAU < 10,000 수준).

- Firestore Free: 읽기/쓰기/삭제 일일 무료 할당. `onSnapshot` 구독 설계 시 불필요한 읽기 폭증을 주의(피드 페이지네이션·캐싱).
- Storage Free: 약 5GB·다운로드 한도. 업로드 전 WebP 압축으로 용량 절감(§2.2).
- Cloud Functions Free: 월 호출/실행시간 무료 한도. 보안상 꼭 필요한 곳에만 함수를 두어 호출 수 최소화.

---

## 9. (부록) 향후 외부 플랫폼 이관 시 보안 철칙

> 현재는 단일 Firebase 프로젝트라 대부분 비해당. **외부 SaaS 포럼(Discourse 등)이나 타사 서버로 커뮤니티 엔진을 이관할 경우에만** 아래를 강제합니다.

- **Rule 1. 식별정보 격리:** 외부 DB에 실제 식별자(uid/이메일/본명)를 평문 매핑 금지. 단방향 가명 ID만 주입 — `pseudonym_id = HMAC-SHA256(uid, System_Pepper_Salt)`.
- **Rule 2. 어드민 감사 추적:** (현재도 적용) De-anonymize 조회는 `audit_logs`에 불변 기록(§5).
- **Rule 3. 단방향 SSO:** 본체를 Identity Provider로 두고 세션을 커뮤니티 방향으로만 주입. 커뮤니티 측 독자 인증 금지.
- **Rule 4. 엣지 레이트 리밋:** 쓰기 트래픽은 Cloudflare/엣지에서 1차 필터, 백엔드는 2차 방어선.
