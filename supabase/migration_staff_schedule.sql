-- Apply after migration_reserve_slot.sql. No changes to existing reservations
-- or the youth request queue. Client roles have no access to staff requests.
begin;
-- The legacy client is allowed to write profiles. Only a trusted deployment
-- or an existing staff administrator may grant access to staff documents.
create table if not exists public.staff_schedule_access (
  user_id text primary key,
  staff boolean not null default false,
  admin boolean not null default false,
  updated_by text not null,
  updated_at timestamptz not null default now()
);
alter table public.staff_schedule_access enable row level security;
revoke all on public.staff_schedule_access from public,anon,authenticated;
grant select,insert,update on public.staff_schedule_access to service_role;

create or replace function public.staff_schedule_enabled(p_id text)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
  select exists(select 1 from public.staff_schedule_access a join public.app_users u on a.user_id=u.id
    where a.user_id=p_id and a.staff and u.is_active and u.data->>'userType'='staff');
$$;
revoke all on function public.staff_schedule_enabled(text) from public,anon,authenticated;
grant execute on function public.staff_schedule_enabled(text) to service_role;

create table if not exists public.staff_room_managers (
  room text not null, staff_id text not null, updated_by text not null,
  primary key(room,staff_id)
);
create table if not exists public.staff_room_requests (
  id uuid primary key default gen_random_uuid(),
  room text not null, on_date date not null, hour text not null check(hour ~ '^(09|1[0-9]|2[01]):00$'),
  applicant_id text not null, applicant text not null, title text not null check(length(title) between 1 and 300),
  teacher text not null default '', department text not null default '',
  status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
  created_at timestamptz not null default now(), decided_at timestamptz, decided_by text
);
-- Idempotent upgrade for already published workbooks and pending requests.
alter table public.staff_room_requests
  add column if not exists note text not null default '' check(length(note)<=120),
  add column if not exists memo text not null default '' check(length(memo)<=200),
  add column if not exists team_id text not null default 'external',
  add column if not exists team_name text not null default '',
  add column if not exists team_key text not null default '',
  add column if not exists co_team_ids jsonb not null default '[]',
  add column if not exists dept_mode text not null default 'team';
create index if not exists staff_room_request_slot on public.staff_room_requests(room,on_date,hour,status);
create index if not exists staff_room_request_applicant on public.staff_room_requests(applicant_id,created_at);
alter table public.staff_room_managers enable row level security;
alter table public.staff_room_requests enable row level security;
revoke all on public.staff_room_managers,public.staff_room_requests from public,anon,authenticated;
grant select,insert,update,delete on public.staff_room_managers,public.staff_room_requests to service_role;

-- Immutable XLSX snapshots. Only the current one is served to active staff.
-- Private and collaborative changes stay separate from the source bytes.
create table if not exists public.staff_workbooks (
  version uuid primary key default gen_random_uuid(),
  active boolean not null default true,
  content bytea not null check (octet_length(content) between 4 and 10485760),
  created_by text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists staff_workbooks_current on public.staff_workbooks(active) where active;
alter table public.staff_workbooks enable row level security;
revoke all on public.staff_workbooks from public,anon,authenticated;
grant select,insert,update on public.staff_workbooks to service_role;

-- Discussion messages are independent of private notes and booking requests.
create table if not exists public.staff_cell_discussions (
  sheet_key text not null, address text not null,
  messages jsonb not null default '[]'::jsonb, resolved boolean not null default false,
  updated_at timestamptz not null default now(),primary key(sheet_key,address)
);
alter table public.staff_cell_discussions enable row level security;
revoke all on public.staff_cell_discussions from public,anon,authenticated;
grant select,insert,update on public.staff_cell_discussions to service_role;

create or replace function public.staff_schedule(p_uid text,p_action text,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  actor public.app_users%rowtype;
  source_version uuid; workbook bytea;
  admin boolean; staff boolean;
  rooms constant text[]:=array['체육관','건강나루','피아노나루','소리나루','상상나루','생각나루','창의나루','세미나실','키움나루','사랑나루','나루지기','멀티미디어','콤마','콤마 스튜디오','링키','행복나루','동행나루','신나루','빛나루','미디어나루','방송나루','스튜디오M','스튜디오H'];
  item jsonb; req public.staff_room_requests%rowtype; manager text; target text;
  wk text; dy text; slot_key text; reservation jsonb; outcome jsonb; monthly jsonb;
  blocks jsonb;
  host text; host_name text; host_key text; co_ids jsonb; co_names text; dept text;
  dept_options jsonb; event_label text; team_list jsonb;
  doc_key text; cell_key text; message text;
  staff_names jsonb; managers jsonb; inbox jsonb; actor_name text; access_list jsonb;
begin
  if p_action='layout' then
    if coalesce(p_payload->>'layout','') not in ('classic','sheet') then
      raise exception 'invalid staff layout';
    end if;
    update public.app_users
      set data=jsonb_set(data,'{staffLayout}',to_jsonb(p_payload->>'layout'),true)
      where id=p_uid and public.staff_schedule_enabled(p_uid);
    if not found then raise insufficient_privilege; end if;
    return jsonb_build_object('actor',p_uid,'staff',true,'layout',p_payload->>'layout');
  end if;
  select * into actor from public.app_users where id=p_uid and is_active is true for share;
  if not found then raise insufficient_privilege; end if;
  admin:=coalesce(actor.role in ('admin','superadmin'),false) and exists(
    select 1 from public.staff_schedule_access a where a.user_id=p_uid and a.admin);
  staff:=public.staff_schedule_enabled(p_uid);
  actor_name:=coalesce(actor.display_name,actor.name,actor.username,p_uid);
  if not staff and not (admin and p_action in ('state','assign')) then raise insufficient_privilege; end if;
  if p_action='workbookRead' then
    select version, content into source_version, workbook from public.staff_workbooks where active;
    if not found then raise exception 'no shared workbook'; end if;
    return jsonb_build_object('actor',p_uid,'staff',true,'workbookId',source_version,
      'base64',replace(encode(workbook,'base64'),chr(10),''));
  elsif p_action='workbookPublish' then
    if not admin or not staff then raise insufficient_privilege; end if;
    if coalesce(length(p_payload->>'base64'),0) not between 8 and 13981016 then
      raise exception 'invalid workbook size';
    end if;
    workbook:=decode(p_payload->>'base64','base64');
    if substring(workbook from 1 for 4)<>decode('504b0304','hex') then
      raise exception 'expected xlsx';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('staff-workbook',0));
    select version into source_version from public.staff_workbooks where active;
    if (p_payload->>'expected') is distinct from source_version::text then
      return jsonb_build_object('error','공용 원본이 변경되었습니다. 새로고침 후 다시 확인하세요.');
    end if;
    update public.staff_workbooks set active=false where active;
    insert into public.staff_workbooks(content,created_by) values (workbook,p_uid)
      returning version into source_version;
    return jsonb_build_object('actor',p_uid,'staff',true,'workbookId',source_version);
  end if;
  if p_action in ('discussions','comment','resolve','reopen') then
    if not staff then raise insufficient_privilege; end if;
    doc_key:=p_payload->>'sheet';
    cell_key:=p_payload->>'address';
    if coalesce(doc_key,'') !~ '^(week:[0-9]{4}-W[0-9]{2}:[0-6]|month:[0-9]{4}-[0-9]{2}|archive:[0-9]{1,10}:[0-9]{1,3})$'
       or (p_action<>'discussions' and coalesce(cell_key,'') !~ '^[A-Z]{1,3}[1-9][0-9]{0,4}$') then
      raise exception 'invalid discussion address';
    end if;
    if p_action='comment' then
      message:=btrim(p_payload->>'message');
      if coalesce(length(message),0) not between 1 and 2000 then raise exception 'invalid comment'; end if;
      insert into public.staff_cell_discussions as d(sheet_key,address,messages)
      values(doc_key,cell_key,jsonb_build_array(jsonb_build_object('name',actor_name,'uid',p_uid,'text',message,'at',clock_timestamp())))
      on conflict(sheet_key,address) do update set messages=d.messages||excluded.messages,resolved=false,updated_at=now();
    elsif p_action in ('resolve','reopen') then
      update public.staff_cell_discussions set resolved=(p_action='resolve'),updated_at=now() where sheet_key=doc_key and address=cell_key;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('address',address,'messages',messages,'resolved',resolved) order by updated_at desc),'[]') into inbox
      from public.staff_cell_discussions where sheet_key=doc_key;
    return jsonb_build_object('actor',p_uid,'staff',staff,'threads',inbox);
  end if;
  if p_action='staffAccess' then
    if not admin or not staff then raise insufficient_privilege; end if;
    target:=p_payload->>'id';
    if target is null or target=p_uid or jsonb_typeof(p_payload->'enabled') is distinct from 'boolean'
       or not exists(select 1 from public.app_users where id=target and is_active and data->>'userType'='staff') then
      raise exception 'invalid staff account';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('staff-access',0));
    if exists(select 1 from public.staff_schedule_access a where a.user_id=target and a.admin) then
      return jsonb_build_object('error','시트 관리자 권한은 서버에서 관리합니다.');
    end if;
    if not (p_payload->>'enabled')::boolean and exists(
      select 1 from public.staff_room_managers where staff_id=target) then
      return jsonb_build_object('error','담당 교실을 다른 직원에게 먼저 배정하세요.');
    end if;
    insert into public.staff_schedule_access(user_id,staff,updated_by)
      values(target,(p_payload->>'enabled')::boolean,p_uid)
      on conflict(user_id) do update set staff=excluded.staff,updated_by=p_uid,updated_at=now();
  elsif p_action='assign' then
    if not admin then raise insufficient_privilege; end if;
    target:=p_payload->>'room';
    if target is null or not target=any(rooms) or jsonb_typeof(p_payload->'staff') is distinct from 'array' then
      raise exception 'invalid assignment';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('staff-access',0));
    perform pg_advisory_xact_lock(hashtextextended('staff-room:'||target,0));
    delete from public.staff_room_managers where room=target;
    for manager in select distinct jsonb_array_elements_text(p_payload->'staff') loop
      if not public.staff_schedule_enabled(manager) then
        raise exception 'inactive staff';
      end if;
      insert into public.staff_room_managers(room,staff_id,updated_by) values(target,manager,p_uid);
    end loop;
    if not exists(select 1 from public.staff_room_managers where room=target)
       and exists(select 1 from public.staff_room_requests where room=target and status='pending') then
      raise exception 'pending requests need a manager';
    end if;
  elsif p_action='submit' then
    if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') not between 1 and 256 then
      raise exception 'invalid batch';
    end if;
    -- Lock in stable order, so an assignment cannot disappear during submit.
    for item in select value from jsonb_array_elements(p_payload->'items') order by value->>'room' loop
      target:=item->>'room';
      if target is null or not target=any(rooms) or (item->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid slot'; end if;
      perform pg_advisory_xact_lock(hashtextextended('staff-room:'||target,0));
      if not exists(select 1 from public.staff_room_managers m
        where m.room=target and public.staff_schedule_enabled(m.staff_id)) then
        raise exception 'no manager';
      end if;
      host:=coalesce(nullif(item->>'teamId',''),'external');
      co_ids:=coalesce(item->'coTeamIds','[]'::jsonb);
      dept:=coalesce(item->>'department','');
      if jsonb_typeof(co_ids)<>'array' or co_ids ? host then raise exception 'invalid co-teams'; end if;
      if host='external' then
        if co_ids<>'[]'::jsonb or dept<>'' then raise exception 'host required'; end if;
        host_name:='';
        host_key:='staff:'||p_uid;
      else
        if not (coalesce(actor.role,'user') in ('admin','superadmin')
              or coalesce(to_jsonb(actor.allowed_teams) ? host,false)) then
          raise exception 'unassigned team';
        end if;
        select t.name,t.dept_config into host_name,dept_options from public.teams t where t.id=host;
        if not found or (dept<>'' and not coalesce(dept_options->>'enabled'='true'
            and (dept_options->'list') ? dept,false)) then raise exception 'invalid team or department'; end if;
        if (select count(*) from public.teams t where co_ids ? t.id) <> jsonb_array_length(co_ids) then
          raise exception 'invalid co-teams';
        end if;
        select string_agg(t.name,' + ' order by c.pos) into co_names
          from jsonb_array_elements_text(co_ids) with ordinality c(id,pos) join public.teams t on t.id=c.id;
        host_name:=host_name||case when dept='' then '' else '/'||dept end||coalesce(' + '||co_names,'');
        host_key:=host||case when dept='' then '' else '__'||dept end||
          coalesce((select '+'||string_agg(value,'+') from jsonb_array_elements_text(co_ids)),'');
      end if;
      insert into public.staff_room_requests(room,on_date,hour,title,teacher,applicant_id,applicant,department,
        note,memo,team_id,team_name,team_key,co_team_ids,dept_mode)
      values(target,(item->>'date')::date,item->>'hour',btrim(item->>'title'),left(coalesce(item->>'teacher',''),80),
        p_uid,actor_name,case when host='external' then coalesce(actor.data->>'department','') else dept end,
        coalesce(item->>'note',''),coalesce(item->>'memo',''),host,host_name,host_key,co_ids,
        case when dept='' then 'team' else 'dept' end) returning * into req;
      insert into public.activity_logs(log_type,user_id,user_name,week_id,day,action,data)
      values('예약_신청',p_uid,actor_name,to_char(req.on_date,'IYYY-"W"IW'),
        (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from req.on_date)::integer],
        req.on_date||' '||req.hour||' '||target,jsonb_build_object('requestId',req.id));

    end loop;
  elsif p_action in ('approve','reject','cancel') then
    select * into req from public.staff_room_requests where id=(p_payload->>'id')::uuid for update;
    if not found or req.status<>'pending' then return jsonb_build_object('error','이미 처리된 신청입니다.'); end if;
    perform pg_advisory_xact_lock(hashtextextended('staff-room:'||req.room,0));
    if p_action='cancel' then
      if req.applicant_id<>p_uid then raise insufficient_privilege; end if;
    elsif not exists(select 1 from public.staff_room_managers where room=req.room and staff_id=p_uid) then
      raise insufficient_privilege;
    end if;
    if p_action='approve' then
      wk:=to_char(req.on_date,'IYYY-"W"IW');
      dy:=(array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from req.on_date)::integer];
      slot_key:=req.hour||'-'||req.room;
      select value::jsonb->'schedules' into monthly from public.app_settings where key='sheet_month_'||to_char(req.on_date,'YYYY-MM');
      if exists(select 1 from public.fixed_schedules f where f.day=dy and f.room=req.room
          and f.start_hour<=req.hour and f.end_hour>req.hour and coalesce(f.data->>'isDeptBlock','false')<>'true'
          and (coalesce(f.data->>'source','')<>'google_sheets' or coalesce(jsonb_array_length(monthly),0)=0))
        or exists(select 1 from jsonb_array_elements(monthly) s where s->>'day'=dy and s->>'room'=req.room
          and s->>'startHour'<=req.hour and s->>'endHour'>req.hour and coalesce(s->>'isDeptBlock','false')<>'true') then
        return jsonb_build_object('error','고정 일정과 겹칩니다. 신청은 대기 상태로 유지됩니다.');
      end if;
      select value::jsonb into blocks from public.app_settings where key='webmaker_blocks';
      if exists(
        select 1 from (
          select value as item from jsonb_array_elements(blocks->'holidays')
          union all
          select value from jsonb_array_elements(blocks->'holidayTimes') where value->>'hour'=req.hour
        ) h where h.item->>'date'=to_char(req.on_date,'YYYY-MM-DD')
          and replace(h.item->>'room',' ','')=replace(req.room,' ','')
      ) then
        return jsonb_build_object('error','홈페이지 휴일 또는 휴일 시간과 겹칩니다.');
      end if;
      if exists (
        select 1 from public.room_blocks b join public.app_users u on u.id=req.applicant_id
          where b.room=req.room and b.day=dy and b.start_hour<=req.hour and b.end_hour>req.hour
          and coalesce(u.role,'user') not in ('admin','superadmin')
          and not coalesce(case when b.data->>'allowedTeamId'='__custom__'
            then (b.data::jsonb->'allowedUserIds') ? req.applicant_id
            else to_jsonb(u.allowed_teams) ? (b.data->>'allowedTeamId') end,false)
      ) then
        return jsonb_build_object('error','신청자에게 허용되지 않은 전용 교실 시간입니다.');
      end if;
      if not public.staff_schedule_enabled(req.applicant_id) then
        return jsonb_build_object('error','신청 직원 계정이 비활성 상태입니다.');
      end if;
      if req.team_id<>'external' and not exists(select 1 from public.app_users u join public.teams t on t.id=req.team_id
          where u.id=req.applicant_id and (u.role in ('admin','superadmin') or to_jsonb(u.allowed_teams) ? t.id)
            and (req.dept_mode<>'dept' or (t.dept_config->>'enabled'='true' and (t.dept_config->'list') ? req.department)))
        then return jsonb_build_object('error','신청자의 활동단 또는 하위부서 권한이 변경되었습니다.'); end if;
      reservation:=jsonb_build_object('week_id',wk,'day_id',dy,'key',slot_key,'room',req.room,'hour',req.hour,
        'team_id',req.team_id,'team_key',coalesce(nullif(req.team_key,''),'staff:'||req.applicant_id),
        'team_name',coalesce(nullif(req.team_name,''),req.title),'lesson_name',req.title,
        'user_id',req.applicant_id,'user_name',req.applicant,'applicant_name',req.applicant,'leader_name',coalesce(nullif(req.teacher,''),req.applicant),
        'status','approved','is_fixed',false,'co_team_ids',req.co_team_ids,'comments','[]'::jsonb,'approved_by',actor_name,
        'department',req.department,'dept_mode',req.dept_mode,'updated_by',p_uid,'note',req.note,'sheet_color','','sheet_owner','','memo',req.memo);
      outcome:=public.reserve_slot(reservation);
      if (outcome->>'ok')::boolean is not true then
        return jsonb_build_object('error','이미 확정된 예약이 있습니다. 기존 예약과 대기 신청을 유지했습니다.');
      end if;
    end if;
    event_label:=case p_action when 'approve' then '승인' when 'reject' then '반려' else '신청취소' end;
    wk:=to_char(req.on_date,'IYYY-"W"IW');
    dy:=(array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from req.on_date)::integer];
    insert into public.activity_logs(log_type,user_id,user_name,week_id,day,action,data)
      values('예약_'||event_label,p_uid,actor_name,wk,dy,req.on_date||' '||req.hour||' '||req.room,
        jsonb_build_object('requestId',req.id));
    if p_action<>'cancel' and req.applicant_id<>p_uid then
      insert into public.notifications(notif_type,to_user_id,from_user_id,from_user_name,message,is_read,data)
        values('reservation',req.applicant_id,p_uid,actor_name,
          req.on_date||' '||req.hour||' '||req.room||' 예약 신청이 '||event_label||'되었습니다.',false,
          jsonb_build_object('weekId',wk,'dayId',dy,'key',req.hour||'-'||req.room,'type','approval_decision'));
    end if;
    update public.staff_room_requests set status=case p_action when 'approve' then 'approved' when 'cancel' then 'cancelled' else 'rejected' end,
      decided_at=now(),decided_by=p_uid where id=req.id;
  elsif p_action<>'state' then raise exception 'unknown action';
  end if;
  select coalesce(jsonb_object_agg(id,coalesce(display_name,name,username,id)),'{}') into staff_names
    from public.app_users where public.staff_schedule_enabled(id)
    and (admin or id=p_uid or exists(select 1 from public.staff_room_managers where staff_id=app_users.id));
  select coalesce(jsonb_object_agg(room,ids),'{}') into managers from (
    select room,jsonb_agg(staff_id order by staff_id) ids from public.staff_room_managers where staff_names ? staff_id group by room
  ) m;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc),'[]') into inbox from (
    select * from public.staff_room_requests q where staff and
      (applicant_id=p_uid or exists(select 1 from public.staff_room_managers m where m.staff_id=p_uid and m.room=q.room))
      and (status='pending' or decided_at>now()-interval '30 days')
  ) r;
  if staff then
    select version into source_version from public.staff_workbooks where active;
    select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,
      'allowed',coalesce(actor.role in ('admin','superadmin') or to_jsonb(actor.allowed_teams) ? t.id,false),
      'departments',case when t.dept_config->>'enabled'='true' then t.dept_config->'list' else '[]'::jsonb end)
      order by t.name),'[]') into team_list from public.teams t;
  end if;
  if admin and staff then
    select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(u.display_name,u.name,u.username,u.id),
        'username',u.username,'enabled',coalesce(a.staff,false)) order by u.display_name,u.id),'[]') into access_list
      from public.app_users u left join public.staff_schedule_access a on a.user_id=u.id
      where u.id<>p_uid and u.is_active and u.data->>'userType'='staff' and not coalesce(a.admin,false);
  end if;
  return jsonb_build_object('actor',p_uid,'name',actor_name,'admin',admin,'staff',staff,'people',staff_names,'staffAccess',access_list,
    'teams',team_list,'managers',managers,'requests',inbox,'workbookId',source_version);
end;
$$;
revoke all on function public.staff_schedule(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.staff_schedule(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
