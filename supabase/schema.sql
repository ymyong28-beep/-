-- 중1-1 수학 학습 플래너 Supabase 테이블 스키마

create table if not exists public.planner_state (
  id text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create or replace function public.set_planner_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_planner_state_updated_at on public.planner_state;
create trigger trg_planner_state_updated_at
before update on public.planner_state
for each row
execute function public.set_planner_updated_at();

alter table public.planner_state enable row level security;

grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.planner_state to anon, authenticated;

drop policy if exists "planner_select_own_row" on public.planner_state;
create policy "planner_select_own_row"
on public.planner_state
for select
to anon, authenticated
using (
  id = coalesce((current_setting('request.headers', true)::jsonb ->> 'x-planner-row-id'), '')
);

drop policy if exists "planner_insert_own_row" on public.planner_state;
create policy "planner_insert_own_row"
on public.planner_state
for insert
to anon, authenticated
with check (
  id = coalesce((current_setting('request.headers', true)::jsonb ->> 'x-planner-row-id'), '')
);

drop policy if exists "planner_update_own_row" on public.planner_state;
create policy "planner_update_own_row"
on public.planner_state
for update
to anon, authenticated
using (
  id = coalesce((current_setting('request.headers', true)::jsonb ->> 'x-planner-row-id'), '')
)
with check (
  id = coalesce((current_setting('request.headers', true)::jsonb ->> 'x-planner-row-id'), '')
);
