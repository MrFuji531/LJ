begin;
create extension if not exists pg_net;
create extension if not exists pg_cron;
create table public.lj_cal_tokens (
  person text primary key check(person in ('james','lee')),
  state uuid unique, expires timestamptz, pending text, token text,
  sources text[] not null default '{}', destination text, issue boolean default false,
  lease timestamptz, synced timestamptz, generation uuid not null default gen_random_uuid()
);
create table public.lj_cal_copies (
  person text references public.lj_cal_tokens on delete cascade,
  entry text, remote text not null default replace(gen_random_uuid()::text,'-',''),
  version int, primary key(person,entry)
);
create table public.lj_cal_worker (secret uuid primary key default gen_random_uuid());
insert into public.lj_cal_worker default values;
alter table public.lj_cal_tokens enable row level security;
alter table public.lj_cal_copies enable row level security;
alter table public.lj_cal_worker enable row level security;
revoke all on public.lj_cal_tokens, public.lj_cal_copies, public.lj_cal_worker from public, anon, authenticated;
grant all on public.lj_cal_tokens, public.lj_cal_copies, public.lj_cal_worker to service_role;
grant select on public.lj_calendar_release, public.lj_calendar_events, public.lj_calendar_exceptions to service_role;
create function public.lj_cal_tick() returns void language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.lj_cal_tokens where token is not null) then
    perform net.http_post(url:='https://dgbbloirhopjkpnckrdp.supabase.co/functions/v1/calendar-google-callback',
      body:='{"action":"worker"}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRnYmJsb2lyaG9wamtwbmNrcmRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc3OTcwMzYsImV4cCI6MjA4MzM3MzAzNn0.iVWe7_wVqvQjCIG70Jr9qka_Gn1WeFlRxsIjIvd0Ayg','x-calendar-worker',(select secret from public.lj_cal_worker)),timeout_milliseconds:=55000);
  end if;
end $$;
revoke all on function public.lj_cal_tick() from public, anon, authenticated;
select cron.schedule('lj-calendar','* * * * *','select public.lj_cal_tick()');
commit;
