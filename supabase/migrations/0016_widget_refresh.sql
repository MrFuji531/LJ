begin;
alter table public.lj_today_keys add column android_token text;
create function public.lj_notify_widgets() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if current_setting('lj.widget_queued', true) = 'yes' then return null; end if;
  if exists(select from public.lj_today_keys where android_token is not null) then
    perform net.http_post(
      url:='https://dgbbloirhopjkpnckrdp.supabase.co/functions/v1/lj-today',
      body:='{"action":"refreshWidgets"}'::jsonb,
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRnYmJsb2lyaG9wamtwbmNrcmRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc3OTcwMzYsImV4cCI6MjA4MzM3MzAzNn0.iVWe7_wVqvQjCIG70Jr9qka_Gn1WeFlRxsIjIvd0Ayg',
      'x-calendar-worker',(select secret from public.lj_cal_worker)),timeout_milliseconds:=30000);
    perform set_config('lj.widget_queued','yes',true);
  end if;
  return null;
exception when others then
  raise warning 'LJ widget refresh could not be queued';
  return null;
end $$;
revoke all on function public.lj_notify_widgets() from public,anon,authenticated;
create trigger lj_widget_events after insert or update or delete on public.lj_calendar_events
for each row execute function public.lj_notify_widgets();
create trigger lj_widget_exceptions after insert or update or delete on public.lj_calendar_exceptions
for each row execute function public.lj_notify_widgets();
commit;
