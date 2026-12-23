create table if not exists public.stack_resolutions(
  user_id uuid not null references auth.users(id) on delete cascade,
  feedback_id text not null check(length(feedback_id) between 1 and 200),
  resolved_at timestamptz not null default now(),
  primary key(user_id,feedback_id)
);
alter table public.stack_resolutions enable row level security;
revoke all on public.stack_resolutions from anon,authenticated,public;
grant select, insert(user_id,feedback_id) on public.stack_resolutions to authenticated;
drop policy if exists see_resolution on public.stack_resolutions;
create policy see_resolution on public.stack_resolutions for select to authenticated
  using ((select auth.uid())=user_id or (select auth.uid())='a990813e-af9d-4e1c-a15d-2e9281128c71');
drop policy if exists owner_resolves on public.stack_resolutions;
create policy owner_resolves on public.stack_resolutions for insert to authenticated
  with check ((select auth.uid())='a990813e-af9d-4e1c-a15d-2e9281128c71');
