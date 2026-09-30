-- youthnaroo: 선착순 원자 예약 함수 reserve_slot
-- Supabase SQL Editor에서 1회 실행. 멱등(여러 번 실행해도 안전).
--
-- 클라이언트(public/js/reservations.js 의 claimSlot)가
--   supabase.rpc('reserve_slot', { p_row: <reservations 행 JSON> })
-- 으로 호출한다. 같은 슬롯(week_id, day_id, key)에 동시에 여러 명이 눌러도 1명만 성공한다.
--   성공: {"ok": true,  "id": <새 행 id>}
--   실패: {"ok": false, "reason": "taken"}
-- 이 함수가 없으면 클라이언트는 '조회 후 삽입' 방식으로 폴백하며, 그 경우 동시 클릭 시 중복이 생길 수 있다.

-- 1) 슬롯 중복을 DB 차원에서 막는 유니크 인덱스.
--    함수 밖 경로(폴백 삽입, 승인 처리 등)에서 생기는 중복까지 막는다.
--    이미 중복 행이 있으면 이 문장이 실패한다. 그때는 아래 쿼리로 중복을 찾아 정리한 뒤 다시 실행:
--      select week_id, day_id, key, count(*) from public.reservations
--      group by 1, 2, 3 having count(*) > 1;
create unique index if not exists reservations_slot_uidx
  on public.reservations (week_id, day_id, key);

-- 2) 원자 예약 함수
create or replace function public.reserve_slot(p_row jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_week text := p_row->>'week_id';
  v_day  text := p_row->>'day_id';
  v_key  text := p_row->>'key';
  v_id   public.reservations.id%type;
begin
  if coalesce(v_week, '') = '' or coalesce(v_day, '') = '' or coalesce(v_key, '') = '' then
    raise exception 'reserve_slot: week_id, day_id, key 는 필수입니다' using errcode = '22023';
  end if;

  -- 같은 슬롯을 노리는 요청을 한 줄로 세운다(트랜잭션 종료 시 자동 해제).
  -- 유니크 인덱스가 없는 환경에서도 1명만 통과한다.
  perform pg_advisory_xact_lock(hashtextextended(v_week || '|' || v_day || '|' || v_key, 0));

  if exists (
    select 1 from public.reservations
    where week_id = v_week and day_id = v_day and key = v_key
  ) then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;

  -- 컬럼을 명시해 id / created_at 등은 테이블 기본값을 쓴다.
  -- jsonb_populate_record 가 각 컬럼 타입(jsonb, boolean 등)에 맞춰 변환한다.
  insert into public.reservations (
    key, week_id, day_id,
    team_id, team_name, team_key,
    user_id, user_name, room, hour, status,
    co_team_ids, is_fixed, note, comments, approved_by,
    lesson_name, memo, sheet_color, sheet_owner, updated_by,
    department, dept_mode, applicant_name, leader_name
  )
  select
    r.key, r.week_id, r.day_id,
    r.team_id, r.team_name, r.team_key,
    r.user_id, r.user_name, r.room, r.hour, coalesce(r.status, 'approved'),
    r.co_team_ids, coalesce(r.is_fixed, false), r.note, r.comments, r.approved_by,
    r.lesson_name, r.memo, r.sheet_color, r.sheet_owner, r.updated_by,
    r.department, r.dept_mode, r.applicant_name, r.leader_name
  from jsonb_populate_record(null::public.reservations, p_row) as r
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
exception
  when unique_violation then
    -- 잠금을 거치지 않은 다른 경로가 먼저 넣은 경우
    return jsonb_build_object('ok', false, 'reason', 'taken');
end;
$$;

-- 3) 앱은 anon 키로 호출한다(로그인 세션은 Firebase Auth).
grant execute on function public.reserve_slot(jsonb) to anon, authenticated;

-- 4) PostgREST 스키마 캐시 갱신 (바로 /rpc/reserve_slot 로 노출되도록)
notify pgrst, 'reload schema';
