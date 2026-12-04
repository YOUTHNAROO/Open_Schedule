-- ============================================================================
-- 유스나루 공간 예약 시스템 — 키오스크 API 키 · 웹훅(Webhook) 스키마 마이그레이션
-- Supabase Dashboard → SQL Editor 에서 1회 실행하세요 (멱등: 여러 번 실행해도 안전).
-- ============================================================================

-- 1) 키오스크 / 외부 연동 API 키 테이블 (원문 키는 저장하지 않고 SHA-256 해시만 저장)
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['read', 'reserve', 'cancel', 'checkin'],
  kiosk_id text not null default '',
  description text not null default '',
  is_active boolean not null default true,
  rate_limit_per_min integer not null default 120,
  last_used_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists api_keys_active_hash_idx
  on public.api_keys (key_hash) where is_active = true;

-- 2) 웹훅 구독 엔드포인트 테이블
create table if not exists public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  secret text not null,
  events text[] not null default array[
    'reservation.created',
    'reservation.updated',
    'reservation.cancelled',
    'reservation.approved',
    'reservation.checkin',
    'schedule.changed',
    'block.changed'
  ],
  is_active boolean not null default true,
  failure_count integer not null default 0,
  last_status_code integer,
  last_error text not null default '',
  last_triggered_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists webhook_endpoints_active_idx
  on public.webhook_endpoints (is_active) where is_active = true;

-- 3) 웹훅 발송 로그 테이블 (최근 이력 추적 및 디버깅용)
create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid references public.webhook_endpoints(id) on delete cascade,
  event text not null,
  event_id text not null,
  url text not null default '',
  payload jsonb not null default '{}'::jsonb,
  status_code integer,
  response_body text not null default '',
  duration_ms integer,
  ok boolean not null default false,
  error text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists webhook_deliveries_created_idx
  on public.webhook_deliveries (created_at desc);

create index if not exists webhook_deliveries_endpoint_idx
  on public.webhook_deliveries (endpoint_id, created_at desc);

-- 4) RLS 설정 (관리자 페이지 및 Edge Function service_role 접근 허용)
-- ※ 프로젝트 정책: 관리자 페이지는 Firebase Auth + Supabase anon 키로 동작하며
--    민감 작업은 Edge Function(kiosk-api)이 service_role로 처리합니다.
--    키오스크 API 키 원문은 DB에 존재하지 않으며(SHA-256 해시만 보관),
--    아래 권한으로 관리자 UI 조회/관리 및 Edge Function 연동을 지원합니다.
alter table public.api_keys disable row level security;
alter table public.webhook_endpoints disable row level security;
alter table public.webhook_deliveries disable row level security;

grant select, insert, update, delete on public.api_keys to anon, authenticated, service_role;
grant select, insert, update, delete on public.webhook_endpoints to anon, authenticated, service_role;
grant select, insert, update, delete on public.webhook_deliveries to anon, authenticated, service_role;

-- 5) 오래된 웹훅 로그 정리 헬퍼 함수 (선택 호출: 최근 1,000건만 유지)
create or replace function public.prune_webhook_deliveries(p_keep integer default 1000)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  with to_delete as (
    select id from public.webhook_deliveries
    order by created_at desc
    offset greatest(p_keep, 100)
  )
  delete from public.webhook_deliveries
  where id in (select id from to_delete);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

grant execute on function public.prune_webhook_deliveries(integer) to service_role;

-- 6) PostgREST 스키마 캐시 즉시 갱신
notify pgrst, 'reload schema';
