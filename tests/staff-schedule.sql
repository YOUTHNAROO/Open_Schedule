-- psql -X -v ON_ERROR_STOP=1 -f tests/staff-schedule.sql
-- Use a new disposable database only. The fixtures must never run in production.
\set ON_ERROR_STOP on
do $$ begin
  if to_regclass('public.app_users') is not null then raise exception 'empty database required'; end if;
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;
create table public.app_users(id text primary key,username text,name text,display_name text,role text,is_active boolean,allowed_teams text[],data jsonb);
create table public.teams(id text primary key,name text,dept_config jsonb);
create table public.activity_logs(log_type text,user_id text,user_name text,week_id text,day text,action text,data jsonb);
create table public.notifications(notif_type text,to_user_id text,from_user_id text,from_user_name text,message text,is_read boolean,data jsonb);
insert into public.teams values('a','활동단','{"enabled":true,"list":["교육"]}'),('b','연합','{}');
create table public.app_settings(key text,value jsonb);
create table public.room_blocks(day text,room text,start_hour text,end_hour text,data jsonb);
create table public.fixed_schedules(day text,room text,start_hour text,end_hour text,data jsonb);
create table public.reservations(id uuid default gen_random_uuid(),key text,week_id text,day_id text,
  team_id text,team_name text,team_key text,user_id text,user_name text,room text,hour text,status text,
  co_team_ids jsonb,is_fixed boolean,note text,comments jsonb,approved_by text,
  lesson_name text,memo text,sheet_color text,sheet_owner text,updated_by text,
  department text,dept_mode text,applicant_name text,leader_name text);
grant select,insert,update on all tables in schema public to service_role;
\ir ../supabase/migration_reserve_slot.sql
\ir ../supabase/migration_staff_schedule.sql
insert into app_users(id,role,is_active,data) values
('admin','admin',true,'{}'),('student','user',true,'{"userType":"youth"}'),
('A','user',true,'{"userType":"staff"}'),('B','user',true,'{"userType":"staff"}'),
('C','user',true,'{"userType":"staff"}'),('inactive','user',false,'{"userType":"staff"}');
insert into public.staff_schedule_access(user_id,staff,admin,updated_by)
  select id,coalesce(data->>'userType'='staff',false),role='admin','fixture' from public.app_users;
update app_users set allowed_teams=array['a'] where id='A';
set role service_role;
do $$
declare
  assignment jsonb:='{"room":"체육관","staff":["B"]}';
  batch jsonb:='{"items":[{"room":"체육관","date":"2027-01-01","hour":"10:00","title":"신청"}]}';
  a jsonb; b jsonb; result jsonb;
begin
  assert not has_function_privilege('anon','public.staff_schedule(text,text,jsonb)','EXECUTE');
  assert not has_table_privilege('anon','staff_room_requests','INSERT');
  begin perform staff_schedule('student','state','{}'); raise exception 'youth'; exception when insufficient_privilege then null; end;
  begin perform staff_schedule('inactive','state','{}'); raise exception 'inactive'; exception when insufficient_privilege then null; end;
  begin perform staff_schedule('A','assign',assignment); raise exception 'admin'; exception when insufficient_privilege then null; end;
  begin perform staff_schedule('student','layout','{"layout":"sheet"}'); raise exception 'requires staff'; exception when insufficient_privilege then null; end;
  begin perform staff_schedule('inactive','layout','{"layout":"sheet"}'); raise exception 'requires active'; exception when insufficient_privilege then null; end;
  begin perform staff_schedule('admin','layout','{"layout":"sheet"}'); raise exception 'admin without staff'; exception when insufficient_privilege then null; end;
  assert staff_schedule('A','layout','{"layout":"sheet","uid":"C"}')->>'layout'='sheet';
  assert (select data->>'staffLayout'='sheet' and data->>'userType'='staff' from app_users where id='A');
  assert (select not data?'staffLayout' from app_users where id='C');
  begin perform staff_schedule('A','layout','{"layout":"split"}'); raise exception 'unexpected layout'; exception when raise_exception then assert sqlerrm='invalid staff layout'; end;
  perform staff_schedule('admin','assign',assignment);
  begin
    perform staff_schedule('C','submit',jsonb_set(batch,'{items,0,teamId}','"a"'));
    raise exception 'unauthorized team';
  exception when raise_exception then assert sqlerrm='unassigned team'; end;
  a:=staff_schedule('A','submit',jsonb_set(batch,'{items,0}',batch#>'{items,0}' ||
     '{"note":"행사 준비","memo":"첫 줄\n둘째 줄","teamId":"a","department":"교육","coTeamIds":["b"],"teacher":"담당"}'::jsonb))->'requests'->0;
  assert a->>'note'='행사 준비' and a->>'memo'=E'첫 줄\n둘째 줄';
  assert a->>'team_name'='활동단/교육 + 연합';
  b:=staff_schedule('C','submit',batch)->'requests'->0;
  assert a->>'id'<>b->>'id';
  assert jsonb_array_length(staff_schedule('B','state','{}')->'requests')=2;
  assert jsonb_array_length(staff_schedule('C','state','{}')->'requests')=1;
  begin perform staff_schedule('C','approve',a); raise exception 'manager'; exception when insufficient_privilege then null; end;
  perform staff_schedule('B','approve',a);
  assert (select count(*) from reservations where week_id='2026-W53' and day_id='fri' and user_id='A')=1;
  assert exists(select 1 from reservations where team_id='a' and department='교육' and dept_mode='dept'
    and co_team_ids='["b"]' and team_name='활동단/교육 + 연합' and note='행사 준비' and memo=E'첫 줄\n둘째 줄'
    and leader_name='담당' and lesson_name='신청');
  assert exists(select 1 from notifications where to_user_id='A' and data->>'weekId'='2026-W53');
  assert exists(select 1 from activity_logs where log_type='예약_승인');
  result:=staff_schedule('B','approve',b);
  assert result ? 'error';
  assert (select count(*) from staff_room_requests where status='pending')=1;
  perform staff_schedule('B','reject',b);
  assert (select count(*) from staff_room_requests where status='rejected')=1;
  b:=staff_schedule('C','submit',batch)->'requests'->0;
  select to_jsonb(q) into b from staff_room_requests q where status='pending';
  perform staff_schedule('C','cancel',b);
  assert (select count(*) from staff_room_requests where status='cancelled')=1;
  insert into fixed_schedules values('fri','체육관','11:00','12:00','{}');
  perform staff_schedule('A','submit',replace(batch::text,'10:00','11:00')::jsonb);
  select to_jsonb(q) into b from staff_room_requests q where status='pending';
  assert staff_schedule('B','approve',b) ? 'error';
  perform staff_schedule('admin','assign','{"room":"체육관","staff":["C"]}');
  begin perform staff_schedule('B','reject',b); raise exception 'previous manager'; exception when insufficient_privilege then null; end;
  perform staff_schedule('C','reject',b);
  insert into room_blocks values('fri','체육관','12:00','13:00','{"allowedTeamId":"__custom__","allowedUserIds":["other"]}');
  perform staff_schedule('A','submit',replace(batch::text,'10:00','12:00')::jsonb);
  select to_jsonb(q) into b from staff_room_requests q where status='pending';
  assert staff_schedule('C','approve',b)->>'error' like '%전용%';
  insert into app_settings values('webmaker_blocks','{"holidayTimes":[{"room":"체육관","date":"2027-01-01","hour":"12:00"}]}');
  assert staff_schedule('C','approve',b)->>'error' like '%휴일%';
  assert (select count(*) from reservations)=1;
  a:='{"sheet":"week:2027-W02:4","address":"D3","message":"첫 댓글","uid":"other"}';
  begin perform staff_schedule('student','comment',a); raise exception 'youth comment'; exception when insufficient_privilege then null; end;
  begin perform staff_schedule('admin','discussions',a); raise exception 'nonstaff'; exception when insufficient_privilege then null; end;
  assert not has_table_privilege('anon','staff_cell_discussions','SELECT');
  result:=staff_schedule('A','comment',a);
  assert result#>>'{threads,0,messages,0,uid}'='A';
  result:=staff_schedule('C','comment',a||'{"message":"답글"}');
  assert jsonb_array_length(result#>'{threads,0,messages}')=2;
  assert (staff_schedule('C','resolve',a)#>>'{threads,0,resolved}')='true';
  assert (staff_schedule('A','reopen',a)#>>'{threads,0,resolved}')='false';
  assert jsonb_array_length(staff_schedule('B','discussions',a||'{"sheet":"week:2027-W02:5"}')->'threads')=0;
  assert (select count(*) from reservations)=1;
end $$;

-- A staff administrator publishes an immutable source. Loading the workbook
-- is a separate operation so inbox polls never return the XLSX.
insert into public.app_users(id,role,is_active,data) values
  ('publisher','admin',true,'{"userType":"staff"}'), ('new-user','admin',true,'{"userType":"staff"}');
insert into public.staff_schedule_access(user_id,staff,admin,updated_by) values ('publisher',true,true,'fixture');
do $$
declare
  a jsonb;
  b jsonb;
  account text;
  file jsonb:=jsonb_build_object('base64','UEsDBAECAwQ=');
begin
  assert not has_table_privilege('anon','staff_workbooks','SELECT');
  assert not has_table_privilege('authenticated','staff_workbooks','INSERT');
  assert not has_table_privilege('authenticated','staff_workbooks','SELECT');
  foreach account in array array['admin','student','inactive','A'] loop
    begin perform staff_schedule(account,'workbookPublish',file);
      raise exception 'requires active staff admin';
    exception when insufficient_privilege then null; end;
  end loop;
  assert not has_table_privilege('anon','staff_schedule_access','UPDATE');
  assert not has_table_privilege('authenticated','staff_schedule_access','INSERT');
  assert not has_function_privilege('anon','public.staff_schedule_enabled(text)','EXECUTE');
  begin perform staff_schedule('new-user','state','{}'); raise exception 'profile flags must not grant access';
    exception when insufficient_privilege then null; end;
  begin perform staff_schedule('admin','staffAccess','{"id":"new-user","enabled":true}'); raise exception 'nonstaff manager';
    exception when insufficient_privilege then null; end;
  a:=staff_schedule('publisher','workbookPublish',file);
  assert a->>'workbookId' is not null;
  assert staff_schedule('B','state','{}')->>'workbookId'=a->>'workbookId';
  assert not (staff_schedule('B','state','{}') ? 'base64');
  assert staff_schedule('B','workbookRead','{}')->>'base64'=file->>'base64';
  foreach account in array array['admin','student','inactive'] loop
    begin perform staff_schedule(account,'workbookRead','{}');
      raise exception 'requires active staff';
    exception when insufficient_privilege then null; end;
  end loop;
  perform staff_schedule('publisher','staffAccess','{"id":"new-user","enabled":true}');
  assert staff_schedule('new-user','workbookRead','{}')->>'base64'=file->>'base64';
  assert not (staff_schedule('new-user','state','{}')->>'admin')::boolean;
  begin perform staff_schedule('new-user','workbookPublish',file); raise exception 'profile cannot grant admin';
    exception when insufficient_privilege then null; end;
  perform staff_schedule('publisher','staffAccess','{"id":"new-user","enabled":false}');
  begin perform staff_schedule('new-user','workbookRead','{}'); raise exception 'revoked';
    exception when insufficient_privilege then null; end;
  assert staff_schedule('publisher','workbookPublish',file) ? 'error';
  b:=staff_schedule('publisher','workbookPublish',file||jsonb_build_object('expected',a->>'workbookId'));
  assert b->>'workbookId'<>a->>'workbookId';
  assert (select count(*) from staff_workbooks where active)=1;
  assert (select count(*) from staff_workbooks)=2;
  assert staff_schedule('A','workbookRead','{}')->>'workbookId'=b->>'workbookId';
  assert (select count(*) from reservations)=1;
end $$;
