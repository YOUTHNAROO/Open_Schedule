-- Run on a fresh test database only. This includes the staff fixtures and
-- stops before setup if app_users already exists.
\ir staff-schedule.sql
reset role;
\ir ../supabase/migration_staff_collaboration.sql
update public.app_users set display_name='일정 담당' where id='A';
set role service_role;
do $$
declare
  a jsonb:='{"workspace":"schedule","since":0,"client":"2fd41049-02e2-48c9-9772-00f60f703a41","cursor":{"page":"week-2027-W01-0","range":"B2:C4","editing":true,"name":"fake","uid":"C"}}';
  b jsonb:=a||'{"client":"2fd41049-02e2-48c9-9772-00f60f703a42"}';
  edit jsonb:='{"writes":{"week-2027-W01-0":{"cells":{"B2":{"v":"미술"}}}}}';
  loser jsonb:='{"writes":{"week-2027-W01-0":{"cells":{"B2":{"v":"음악"}}}}}';
  r jsonb;
  uid text;
begin
  assert not has_function_privilege('anon','public.staff_sheet_sync(text,jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.staff_sheet_sync(text,jsonb)','EXECUTE');
  assert not has_table_privilege('anon','staff_sheet_pages','SELECT');
  assert not has_table_privilege('authenticated','staff_sheet_presence','SELECT');
  foreach uid in array array['student','inactive','admin','unknown','new-user'] loop
    begin perform staff_sheet_sync(uid,a||edit); raise exception 'staff only'; exception when insufficient_privilege then null; end;
  end loop;
  r:=staff_sheet_sync('A',a||edit);
  assert (r->>'accepted')::boolean and r->>'rev'='1';
  r:=staff_sheet_sync('B',b||loser);
  assert not (r->>'accepted')::boolean and r->>'rev'='1';
  assert r#>>'{pages,week-2027-W01-0,cells,B2,v}'='미술';
  assert r#>>'{peers,0,name}'='일정 담당' and r#>>'{peers,0,uid}'='A';
  assert r#>>'{peers,0,range}'='B2:C4' and r#>>'{peers,0,editing}'='true';
  perform staff_sheet_sync('A',a||'{"client":"2fd41049-02e2-48c9-9772-00f60f703a43","cursor":{"page":"week-2027-W01-0","range":"E5"}}');
  r:=staff_sheet_sync('B',b);
  assert jsonb_array_length(r->'peers')=1 and r#>>'{peers,0,range}'='E5';
  assert staff_sheet_sync('B',b||'{"since":1}')->'pages'='{}'::jsonb;
  r:=staff_sheet_sync('C',a||jsonb_build_object('workspace','xlsx-'||repeat('a',64)));
  assert r->'peers'='[]'::jsonb and r->'pages'='{}'::jsonb;
  r:=staff_sheet_sync('B',b||'{"since":1,"writes":{"week-2027-W01-0":{}}}');
  assert r->>'rev'='2' and r#>'{pages,week-2027-W01-0}'='{}'::jsonb;
  perform staff_sheet_sync('B',b||'{"leave":true}');
  assert staff_sheet_sync('A',a)->'peers'='[]'::jsonb;
  update staff_sheet_presence set seen_at=now()-interval '25 seconds';
  assert staff_sheet_sync('B',b)->'peers'='[]'::jsonb;
  update app_users set is_active=false where id='B';
  assert staff_sheet_sync('A',a)->'peers'='[]'::jsonb;
  begin perform staff_sheet_sync('B',b); raise exception 'access must be revoked'; exception when insufficient_privilege then null; end;
  assert (select count(*) from reservations)=1;
end $$;
