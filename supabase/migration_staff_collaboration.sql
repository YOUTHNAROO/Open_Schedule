-- Run after migration_staff_schedule.sql. Staff collaborate on sparse overrides,
-- never on the reservation rows or on the source workbook.
create table if not exists public.staff_sheet_pages (
  workspace text not null, page text not null, revision bigint not null,
  body jsonb not null, updated_by text not null, updated_at timestamptz not null default now(),
  primary key (workspace,page)
);
create index if not exists staff_sheet_changes on public.staff_sheet_pages(workspace,revision desc);
create table if not exists public.staff_sheet_presence (
  workspace text not null, actor text not null, client uuid not null, cursor_data jsonb not null,
  seen_at timestamptz not null default clock_timestamp(), primary key(workspace,actor,client)
);
alter table public.staff_sheet_presence add column if not exists moved_at timestamptz not null default clock_timestamp();
create index if not exists staff_sheet_expiry on public.staff_sheet_presence(seen_at);
alter table public.staff_sheet_pages enable row level security;
alter table public.staff_sheet_presence enable row level security;
revoke all on public.staff_sheet_pages,public.staff_sheet_presence from public,anon,authenticated;
grant select,insert,update on public.staff_sheet_pages to service_role;
grant select,insert,update,delete on public.staff_sheet_presence to service_role;

create or replace function public.staff_sheet_sync(p_uid text,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  room text:=p_payload->>'workspace';
  sid uuid:=(p_payload->>'client')::uuid;
  loc jsonb:=p_payload->'cursor';
  since bigint:=(p_payload->>'since')::bigint;
  writes jsonb:=coalesce(p_payload->'writes','{}'::jsonb);
  rev bigint;
  accepted boolean:=false;
  changes jsonb;
  peers jsonb;
  valid_page constant text:='^(week-[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])-[0-6]|month-[0-9]{4}-(0[1-9]|1[0-2])|tab-[0-9]{1,3})$';
begin
  if not exists(select 1 from public.app_users where id=p_uid and is_active is true
      and data->>'userType'='staff') then raise insufficient_privilege; end if;
  if room is null or room !~ '^(schedule|xlsx-[a-f0-9]{64})$' or sid is null then
    raise exception 'Invalid workspace';
  end if;
  if p_payload->>'leave'='true' then
    delete from public.staff_sheet_presence where workspace=room and actor=p_uid and client=sid;
    return jsonb_build_object('actor',p_uid,'staff',true);
  end if;
  if since is null or since<0 or coalesce(loc->>'page','') !~ valid_page
     or coalesce(loc->>'range','') !~ '^[A-Z]{1,3}[1-9][0-9]{0,4}(:[A-Z]{1,3}[1-9][0-9]{0,4})?$'
     or jsonb_typeof(writes)<>'object' or octet_length(writes::text)>4000000 then
    raise exception 'Invalid sheet update';
  end if;

  -- A reader sees a consistent revision and set of changed pages. A writer
  -- must have observed that exact revision, or rebase on the returned pages.
  if writes='{}'::jsonb then
    perform pg_advisory_xact_lock_shared(hashtextextended('editor:'||room,0));
  else
    perform pg_advisory_xact_lock(hashtextextended('editor:'||room,0));
  end if;
  select coalesce(max(revision),0) into rev from public.staff_sheet_pages where workspace=room;
  if writes<>'{}'::jsonb and since=rev then
    if exists(select 1 from jsonb_each(writes) as p where p.key !~ valid_page
        or (room='schedule' and p.key like 'tab-%') or jsonb_typeof(p.value)<>'object'
        or p.value-array['cells','merges','widths','heights']<>'{}'::jsonb) then
      raise exception 'Invalid sheet';
    end if;
    rev:=rev+1;
    insert into public.staff_sheet_pages(workspace,page,revision,body,updated_by)
      select room,key,rev,value,p_uid from jsonb_each(writes)
      on conflict(workspace,page) do update set revision=excluded.revision,body=excluded.body,
        updated_by=p_uid,updated_at=now();
    accepted:=true;
  end if;
  select coalesce(jsonb_object_agg(page,body),'{}'::jsonb) into changes
    from public.staff_sheet_pages where workspace=room and (revision>since or since>rev);

  -- Never accept an identity, colour or display name from a peer.
  loc:=jsonb_build_object('page',loc->>'page','range',loc->>'range',
    'editing',coalesce(loc->>'editing'='true',false));
  delete from public.staff_sheet_presence where seen_at<clock_timestamp()-interval '30 seconds';
  if p_payload->>'away'='true' then
    delete from public.staff_sheet_presence where workspace=room and actor=p_uid and client=sid;
  else
    insert into public.staff_sheet_presence as p(workspace,actor,client,cursor_data)
      values(room,p_uid,sid,loc)
      on conflict(workspace,actor,client) do update set cursor_data=excluded.cursor_data,seen_at=excluded.seen_at,
        moved_at=case when p.cursor_data<>excluded.cursor_data then excluded.seen_at else p.moved_at end
      where p.cursor_data<>excluded.cursor_data or p.seen_at<clock_timestamp()-interval '4 seconds';
  end if;
  select coalesce(jsonb_agg(p.cursor_data||jsonb_build_object('client',p.client,'uid',p.actor,
      'name',coalesce(nullif(u.display_name,''),nullif(u.name,''),u.username,p.actor)) order by p.actor,p.client),
    '[]'::jsonb) into peers
    from (
      select distinct on (actor) actor,client,cursor_data from public.staff_sheet_presence
      where workspace=room and actor<>p_uid and seen_at>clock_timestamp()-interval '15 seconds'
      order by actor,moved_at desc,client
    ) p join public.app_users u on u.id=p.actor
    where u.is_active is true and u.data->>'userType'='staff';
  return jsonb_build_object('actor',p_uid,'staff',true,'rev',rev,'pages',changes,
    'accepted',accepted,'peers',peers);
end $$;
revoke all on function public.staff_sheet_sync(text,jsonb) from public,anon,authenticated;
grant execute on function public.staff_sheet_sync(text,jsonb) to service_role;
