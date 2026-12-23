begin;
create table public.lj_today_keys (
  person text primary key check (person in ('james','lee')),
  digest text unique not null
);
alter table public.lj_today_keys enable row level security;
revoke all on public.lj_today_keys from public, anon, authenticated;
grant all on public.lj_today_keys to service_role;
commit;
