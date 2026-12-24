begin;
alter table public.lj_today_keys add column selected_day date, add column selected_until timestamptz;

-- Called by the saved app on launch/resume. A widget key cannot consume a date.
create function public.lj_widget_arrival() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  access_state jsonb := public.lj_calendar_access();
  target date;
begin
  if (access_state->>'available')::boolean then
    select selected_day into target from public.lj_today_keys
      where person=public.lj_calendar_who() and selected_until > now()
      for update;
    if target is not null then
      update public.lj_today_keys set selected_day=null,selected_until=null
        where person=public.lj_calendar_who();
      return access_state || jsonb_build_object('widgetDay',target);
    end if;
  end if;
  return access_state;
end $$;
revoke all on function public.lj_widget_arrival() from public,anon;
grant execute on function public.lj_widget_arrival() to authenticated;
commit;
