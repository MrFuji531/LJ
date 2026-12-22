begin;
alter table public.lj_cal_tokens
  add column provider text not null default 'google' check (provider in ('google','outlook','icloud')),
  add column next_provider text check (next_provider in ('google','outlook','icloud'));
alter table public.lj_cal_copies add column external_id text;
commit;
