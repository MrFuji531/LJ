-- Calendar remains disabled for release until provider setup and end-to-end checks
-- are complete. James can privately preview it; Lee cannot read or mutate it.
begin;
create table public.lj_calendar_release (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  release_at timestamptz not null default '2026-12-24T13:00:00Z'
);
insert into public.lj_calendar_release(id) values(true);
alter table public.lj_calendar_release enable row level security;
revoke all on public.lj_calendar_release from anon, authenticated;

create function public.lj_calendar_who() returns text language sql stable security definer
set search_path = '' as $$
  select case email when 'james@lj.app' then 'james' when 'lee@lj.app' then 'lee' end
  from auth.users where id = auth.uid()
$$;
create function public.lj_calendar_access() returns jsonb language sql stable security definer
set search_path = '' as $$
  select jsonb_build_object(
    'available', coalesce(public.lj_calendar_who() = 'james' or
      (public.lj_calendar_who() = 'lee' and enabled and now() >= release_at), false),
    'released', coalesce(public.lj_calendar_who() in ('james', 'lee') and enabled and now() >= release_at, false))
  from public.lj_calendar_release where id
$$;
create function public.lj_calendar_allowed() returns boolean language sql stable security definer
set search_path = '' as $$ select coalesce((public.lj_calendar_access()->>'available')::boolean, false) $$;

create table public.lj_calendar_events (
  id uuid primary key,
  title text not null check(length(trim(title)) between 1 and 200),
  location text not null default '' check(length(location) <= 300),
  start_local timestamp not null check(start_local >= '2026-12-01'),
  end_local timestamp not null,
  all_day boolean not null default false,
  repeat jsonb not null default '{"frequency":"none","until":null,"count":null}',
  created_by text not null check(created_by in ('james','lee')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(end_local > start_local and end_local <= start_local + interval '366 days'),
  check(not all_day or (start_local::time = '00:00' and end_local::time = '00:00')),
  check(repeat->>'frequency' in ('none','daily','weekdays','weekly','fortnightly','monthly','yearly'))
);
create table public.lj_calendar_exceptions (
  event_id uuid references public.lj_calendar_events(id) on delete cascade,
  original_start timestamp not null,
  cancelled boolean not null default false,
  title text not null check(length(trim(title)) between 1 and 200),
  location text not null default '' check(length(location) <= 300),
  start_local timestamp not null check(start_local >= '2026-12-01'),
  end_local timestamp not null,
  all_day boolean not null,
  primary key(event_id, original_start),
  check(end_local > start_local and end_local <= start_local + interval '366 days'),
  check(not all_day or (start_local::time = '00:00' and end_local::time = '00:00'))
);
alter table public.lj_calendar_events enable row level security;
alter table public.lj_calendar_exceptions enable row level security;
revoke all on public.lj_calendar_events, public.lj_calendar_exceptions from anon, authenticated;
grant select on public.lj_calendar_events, public.lj_calendar_exceptions to authenticated;
create policy calendar_read on public.lj_calendar_events for select to authenticated using(public.lj_calendar_allowed());
create policy calendar_read on public.lj_calendar_exceptions for select to authenticated using(public.lj_calendar_allowed());

-- All writes use RPCs: preserve authorship, validate repeats, and reject stale edits.
create function public.lj_calendar_save(p_id uuid, p_version integer, p_occurrence timestamp, p_event jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare old public.lj_calendar_events; s timestamp; e timestamp; r jsonb; n integer;
begin
  if not public.lj_calendar_allowed() then raise exception 'Calendar unavailable'; end if;
  s := (p_event->>'start_local')::timestamp; e := (p_event->>'end_local')::timestamp; r := p_event->'repeat';
  if s is null or e is null or r is null or r->>'frequency' is null then raise exception 'Invalid event'; end if;
  if (s at time zone 'Australia/Melbourne') at time zone 'Australia/Melbourne' <> s or
     (e at time zone 'Australia/Melbourne') at time zone 'Australia/Melbourne' <> e then raise exception 'Invalid daylight-saving time'; end if;
  n := (r->>'count')::integer;
  if (n is not null and (n < 1 or n > 999)) or
    (r->>'until' is not null and ((r->>'until')::date < s::date or n is not null)) then raise exception 'Invalid repeat end'; end if;
  if p_version is null then
    if p_occurrence is not null then raise exception 'Invalid occurrence'; end if;
    insert into public.lj_calendar_events(id,title,location,start_local,end_local,all_day,repeat,created_by)
    values(p_id,trim(p_event->>'title'),coalesce(p_event->>'location',''),s,e,(p_event->>'all_day')::boolean,r,public.lj_calendar_who())
    on conflict(id) do nothing;
    if not found and not exists (
      select 1 from public.lj_calendar_events where id=p_id and version=1
        and created_by=public.lj_calendar_who() and title=trim(p_event->>'title')
        and location=coalesce(p_event->>'location','') and start_local=s and end_local=e
        and all_day=(p_event->>'all_day')::boolean and repeat=r
    ) then raise exception 'Event changed'; end if;
  else
    select * into old from public.lj_calendar_events where id=p_id for update;
    if not found or old.version<>p_version then raise exception 'Event changed'; end if;
    if p_occurrence is null then
      update public.lj_calendar_events set title=trim(p_event->>'title'), location=coalesce(p_event->>'location',''),
        start_local=s,end_local=e,all_day=(p_event->>'all_day')::boolean,repeat=r,version=version+1,updated_at=now() where id=p_id;
      delete from public.lj_calendar_exceptions where event_id=p_id;
    else
      if old.repeat->>'frequency'='none' or p_occurrence < old.start_local then raise exception 'Invalid occurrence'; end if;
      insert into public.lj_calendar_exceptions(event_id,original_start,title,location,start_local,end_local,all_day)
      values(p_id,p_occurrence,trim(p_event->>'title'),coalesce(p_event->>'location',''),s,e,(p_event->>'all_day')::boolean)
      on conflict(event_id,original_start) do update set title=excluded.title,location=excluded.location,start_local=excluded.start_local,
        end_local=excluded.end_local,all_day=excluded.all_day,cancelled=false;
      update public.lj_calendar_events set version=version+1,updated_at=now() where id=p_id;
    end if;
  end if;
end $$;

create function public.lj_calendar_delete(p_id uuid,p_version integer,p_occurrence timestamp)
returns void language plpgsql security definer set search_path = '' as $$
declare old public.lj_calendar_events;
begin
  if not public.lj_calendar_allowed() then raise exception 'Calendar unavailable'; end if;
  select * into old from public.lj_calendar_events where id=p_id for update;
  if not found or old.version<>p_version then raise exception 'Event changed'; end if;
  if p_occurrence is null then delete from public.lj_calendar_events where id=p_id;
  else
    if old.repeat->>'frequency'='none' or p_occurrence < old.start_local then raise exception 'Invalid occurrence'; end if;
    insert into public.lj_calendar_exceptions(event_id,original_start,title,location,start_local,end_local,all_day,cancelled)
    values(p_id,p_occurrence,old.title,old.location,p_occurrence,p_occurrence+(old.end_local-old.start_local),old.all_day,true)
    on conflict(event_id,original_start) do update set cancelled=true;
    update public.lj_calendar_events set version=version+1,updated_at=now() where id=p_id;
  end if;
end $$;
revoke all on function public.lj_calendar_who(), public.lj_calendar_access(), public.lj_calendar_allowed(),
  public.lj_calendar_save(uuid,integer,timestamp,jsonb), public.lj_calendar_delete(uuid,integer,timestamp) from public, anon;
grant execute on function public.lj_calendar_access(), public.lj_calendar_allowed(),
  public.lj_calendar_save(uuid,integer,timestamp,jsonb), public.lj_calendar_delete(uuid,integer,timestamp) to authenticated;
commit;
