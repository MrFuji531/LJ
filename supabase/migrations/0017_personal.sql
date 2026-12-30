begin;
alter table public.lj_calendar_events add column together boolean not null default false;
alter table public.lj_cal_tokens add column import_from date, add column export_from timestamptz;
create table public.lj_google_events(
 id uuid primary key default gen_random_uuid(), created_by text not null check(created_by in ('lee','james')),
 remote text not null, title text not null, location text not null, start_local timestamp not null,
 end_local timestamp not null, all_day boolean not null, together boolean not null default false,
 google boolean not null default true, repeat jsonb not null default '{"frequency":"none","count":null,"until":null}',
 unique(created_by,remote)
);
alter table public.lj_google_events enable row level security;
revoke all on public.lj_google_events from public,anon,authenticated;
grant select on public.lj_google_events to authenticated;
create policy google_read on public.lj_google_events for select to authenticated using(public.lj_calendar_allowed());
grant all on public.lj_google_events to service_role;

create function public.lj_attend(event_key uuid, joining boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.lj_calendar_allowed() then raise exception 'Unavailable'; end if;
 update public.lj_calendar_events set together=joining where id=event_key and created_by<>public.lj_calendar_who();
 if not found then
   update public.lj_google_events set together=joining where id=event_key and created_by<>public.lj_calendar_who();
   if not found then raise exception 'Unavailable'; end if;
 end if;
end $$;
revoke all on function public.lj_attend from public,anon;
grant execute on function public.lj_attend to authenticated;
create trigger lj_google_widget after insert or update or delete on public.lj_google_events for each row execute function public.lj_notify_widgets();

create function public.lj_import_google(who text, gen uuid, items jsonb, first_day date) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.lj_cal_tokens where person=who and generation=gen and token is not null and import_from=first_day for update;
 if not found then raise exception 'Connection changed'; end if;
 insert into public.lj_google_events as g(created_by,remote,title,location,start_local,end_local,all_day,repeat)
 select who,r.remote,r.title,r.location,r.start_local,r.end_local,r.all_day,r.repeat
 from jsonb_to_recordset(items) r(remote text,title text,location text,start_local timestamp,end_local timestamp,all_day boolean,repeat jsonb)
 on conflict(created_by,remote) do update set
 title=excluded.title,location=excluded.location,start_local=excluded.start_local,end_local=excluded.end_local,all_day=excluded.all_day,repeat=excluded.repeat
 where (g.title,g.location,g.start_local,g.end_local,g.all_day,g.repeat) is distinct from
 (excluded.title,excluded.location,excluded.start_local,excluded.end_local,excluded.all_day,excluded.repeat);
 delete from public.lj_google_events g where created_by=who and not exists(select from jsonb_array_elements(items) i where i->>'remote'=g.remote);
end $$;
revoke all on function public.lj_import_google from public,anon,authenticated;
grant execute on function public.lj_import_google to service_role;

create table public.lj_devices(endpoint text primary key,person text not null,subscription jsonb not null,tabs text[] not null);
alter table public.lj_devices enable row level security;
revoke all on public.lj_devices from public,anon,authenticated;
grant all on public.lj_devices to service_role;
create function public.lj_alert_new() returns trigger language plpgsql security definer set search_path='' as $$
declare actor text:=public.lj_calendar_who(); recipient text; section text; v jsonb:=to_jsonb(new);
begin
 if actor is null then return null; end if;
 recipient:=case when actor='lee' then 'james' else 'lee' end;
 section:=case tg_table_name when 'lj_calendar_events' then 'calendar' when 'lj_todos' then 'todo' when 'lj_titles' then case when v->>'kind'='tv' then 'shows' else 'movies' end end;
 if exists(select from public.lj_devices where person=recipient and section=any(tabs)) then
 perform net.http_post(url:='https://dgbbloirhopjkpnckrdp.supabase.co/functions/v1/lj-alert',
 body:=jsonb_build_object('recipient',recipient,'tab',section,'title',left(coalesce(v->>'title',v->>'text'),140),'day',left(v->>'start_local',10),'id',v->>'id'),
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRnYmJsb2lyaG9wamtwbmNrcmRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc3OTcwMzYsImV4cCI6MjA4MzM3MzAzNn0.iVWe7_wVqvQjCIG70Jr9qka_Gn1WeFlRxsIjIvd0Ayg','x-calendar-worker',(select secret from public.lj_cal_worker)),timeout_milliseconds:=30000);
 end if;
 return null;
exception when others then raise warning 'Notification unavailable'; return null;
end $$;
revoke all on function public.lj_alert_new from public,anon,authenticated;
create trigger lj_new_calendar after insert on public.lj_calendar_events for each row execute function public.lj_alert_new();
create trigger lj_new_title after insert on public.lj_titles for each row execute function public.lj_alert_new();
create trigger lj_new_task after insert on public.lj_todos for each row execute function public.lj_alert_new();
commit;
