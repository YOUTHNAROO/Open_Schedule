-- youthnaroo: 부서/표시명/청소년·직원 기능 + 데이터 통일을 위한 스키마 추가
-- Supabase SQL Editor에서 1회 실행. 모두 IF NOT EXISTS / 멱등.

-- 1) 활동단(teams)에 하위 부서 설정 + 약어 추가
--    dept_config = { "enabled": bool, "list": ["부서A","부서B", ...] }
alter table public.teams
  add column if not exists dept_config jsonb not null default '{"enabled":false,"list":[]}'::jsonb;
alter table public.teams
  add column if not exists short_name text;
-- (선택) 활동단 리더/슬랙 알림 기능을 쓰려면 아래 컬럼 필요. 없으면 admin이 자동으로 빼고 저장함.
alter table public.teams
  add column if not exists leader_ids jsonb not null default '[]'::jsonb;
alter table public.teams
  add column if not exists slack_webhook_url text;

-- 2) 초대코드(invite_codes)에 메타 추가
--    meta = { "name": 이름, "userType": "youth"|"staff", "department": 부서, "deptEnabled": bool }
alter table public.invite_codes
  add column if not exists meta jsonb not null default '{}'::jsonb;

-- (참고) app_users.data(jsonb)에 department, userType, photoUrl, communityNickname,
--        communityPhotoUrl, securityQuestion 등을 저장하므로 추가 컬럼 불필요.

-- 3) (선택) invite_codes에 created_at 기본값이 없다면 보강
alter table public.invite_codes
  alter column created_at set default now();

-- 4) 연합활동: 한 타임에 여러 동아리가 함께 쓰는 경우 참여 동아리 ID 배열
alter table public.reservations
  add column if not exists co_team_ids jsonb not null default '[]'::jsonb;

-- 5) (선택) 인덱스: 사용자 username 조회 가속
create index if not exists app_users_username_idx on public.app_users (username);
create index if not exists invite_codes_code_idx on public.invite_codes (code);

-- ===== 일괄승인 · 다중 신청 대기열 · 하위부서 표시 =====
-- 6) 예약 신청 대기열: 한 슬롯에 여러 팀이 동시에 신청할 수 있게 별도 테이블로 관리.
--    reservations 는 확정(승인) 1행만 유지하고, 대기/거절/취소는 이 테이블에서 관리한다.
create table if not exists public.reservation_requests (
  id uuid primary key default gen_random_uuid(),
  week_id text not null,
  day_id text not null,
  key text not null,                     -- "{hour}-{room}" (슬래시→언더스코어)
  team_id text,
  team_name text,
  user_id text,
  user_name text,
  department text,                       -- 하위부서 표시용 (신청자 본인 부서)
  co_team_ids jsonb not null default '[]'::jsonb,
  lesson_name text,
  note text,
  memo text,
  status text not null default 'pending', -- pending | approved | rejected | cancelled
  decided_by text,                        -- 결정한 관리자
  decided_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists reservation_requests_lookup_idx
  on public.reservation_requests (week_id, day_id, key);
create index if not exists reservation_requests_status_idx
  on public.reservation_requests (status);

-- 7) 런타임 설정(예약 승인 on/off 등). key=예약_승인, value={"enabled":bool}
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now(),
  updated_by text
);

-- 8) 확정 예약에 하위부서/담당자/신청자/병합키 컬럼 추가
alter table public.reservations
  add column if not exists department text,
  add column if not exists dept_mode text,
  add column if not exists applicant_name text,
  add column if not exists leader_name text,
  add column if not exists team_key text;

alter table public.reservation_requests
  add column if not exists dept_mode text,
  add column if not exists applicant_name text,
  add column if not exists leader_name text,
  add column if not exists team_key text;

-- 9) 새 테이블은 기존 테이블과 동일하게 RLS 비활성(anon 키로 전면 접근).
--    RLS가 켜져 있으면 .insert().select().single()이 INSERT는 성공해도 SELECT 응답을
--    읽지 못해 '권한이 없습니다' 오류를 던지는 문제가 생긴다. 멱등(이미 꺼져 있으면 no-op).
alter table public.reservation_requests disable row level security;
alter table public.app_settings disable row level security;

-- 운영 체크:
-- app_settings 토글 저장이 권한 오류(42501)로 막히면 위 한 줄이 실제 배포 DB에 적용되지 않은 상태다.
