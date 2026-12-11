-- Equipe v2: tarefas abertas por padrão; "Trancada" é escolha de quem cria.
-- Trancada aparece só como cadeado para quem não recebe, não criou, não cuida da pessoa e não é pastor.
alter table public.team_tasks add column if not exists locked boolean not null default false;

insert into public.team_access (manager_id, person_id)
select m.id, p.id from public.team_people m, public.team_people p
 where m.name = 'Isabelle Stewsrt' and p.name = 'Richard Stewsrt'
 on conflict do nothing;

-- Qual raia (Isabelle ou Richard) o login compartilhado da equipe está usando.
create table if not exists public.central_core_acting (
  user_id uuid primary key,
  person_id uuid not null references public.team_people (id) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.central_core_acting enable row level security;
revoke all on public.central_core_acting from anon, authenticated;

create or replace function public.core_set_acting(p_core_name text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.is_core() then raise exception 'apenas login da equipe'; end if;
  select id into pid from public.team_people where core_name = p_core_name and active limit 1;
  if pid is null then raise exception 'pessoa desconhecida'; end if;
  insert into public.central_core_acting (user_id, person_id, updated_at) values (auth.uid(), pid, now())
    on conflict (user_id) do update set person_id = excluded.person_id, updated_at = now();
  return pid;
end $$;

-- O login age como a pessoa p? (ela mesma, ou alguém de quem ela cuida)
create or replace function public.acts_as(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null and (
    p = public.my_person()
    or exists (select 1 from public.team_access a where a.manager_id = public.my_person() and a.person_id = p)
    or (public.is_core() and (
      p = (select c.person_id from public.central_core_acting c where c.user_id = auth.uid())
      or exists (select 1 from public.team_access a join public.central_core_acting c on c.person_id = a.manager_id
                  where c.user_id = auth.uid() and a.person_id = p)))
    or public.is_pastor()
  )
$$;

create or replace function public.team_can_see(t public.team_tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce(t.locked, false)
      or public.is_pastor()
      or (not public.is_core() and t.created_by_user = auth.uid())
      or public.acts_as(t.person_id)
      or public.acts_as(t.created_by_person)
$$;

create or replace function public.team_can_edit(t public.team_tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.acts_as(t.person_id)
      or (not public.is_core() and t.created_by_user = auth.uid())
      or public.acts_as(t.created_by_person)
$$;

create or replace function public.team_board() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
    'id', t.id, 'person_id', t.person_id,
    'visible', v.ok, 'locked', t.locked,
    'title', case when v.ok then t.title end,
    'description', case when v.ok then t.description end,
    'due_date', case when v.ok then t.due_date end,
    'done', t.done, 'done_at', case when v.ok then t.done_at end,
    'created_by_person', case when v.ok then t.created_by_person end,
    'created_by_user', case when v.ok then t.created_by_user end,
    'copied_task_id', case when v.ok then t.copied_task_id end,
    'copied_date', case when v.ok then t.copied_date end,
    'created_at', t.created_at,
    'can_edit', v.ok and e.ok
  ) order by t.due_date nulls last, t.created_at), '[]'::json)
  from public.team_tasks t,
       lateral (select public.team_can_see(t) as ok) v,
       lateral (select public.team_can_edit(t) as ok) e
  where auth.uid() is not null
    and (public.my_person() is not null or public.is_core())
$$;

create or replace function public.team_my_lanes() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'managed', coalesce((select json_agg(p.id) from public.team_people p where p.active and public.acts_as(p.id)), '[]'::json),
    'acting', (select c.person_id from public.central_core_acting c where c.user_id = auth.uid())
  )
$$;

revoke execute on function public.core_set_acting(text), public.acts_as(uuid), public.team_can_see(public.team_tasks), public.team_can_edit(public.team_tasks), public.team_board(), public.team_my_lanes() from public, anon;
grant execute on function public.core_set_acting(text), public.acts_as(uuid), public.team_can_see(public.team_tasks), public.team_can_edit(public.team_tasks), public.team_board(), public.team_my_lanes() to authenticated, service_role;

drop policy if exists team_tasks_select on public.team_tasks;
create policy team_tasks_select on public.team_tasks for select to authenticated
  using (public.team_can_see(team_tasks));

drop policy if exists team_tasks_insert on public.team_tasks;
create policy team_tasks_insert on public.team_tasks for insert to authenticated
  with check (public.acts_as(person_id));

drop policy if exists team_tasks_update on public.team_tasks;
create policy team_tasks_update on public.team_tasks for update to authenticated
  using (public.team_can_edit(team_tasks))
  with check (public.team_can_edit(team_tasks));

-- Apagar: quem criou, ou quem cuida da pessoa (quem só recebeu não apaga)
drop policy if exists team_tasks_delete on public.team_tasks;
create policy team_tasks_delete on public.team_tasks for delete to authenticated
  using ((not public.is_core() and created_by_user = auth.uid())
         or (public.is_core() and created_by_person is not null and public.acts_as(created_by_person))
         or (person_id is distinct from public.my_person() and public.acts_as(person_id))
         or (created_by_person is not null and public.acts_as(created_by_person) and not public.acts_as(person_id)));

create or replace function public.team_tasks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_core() then
      new.created_by_user := auth.uid();
      new.created_by_person := public.my_person();
    else
      new.created_by_user := coalesce(new.created_by_user, auth.uid());
      if new.created_by_person is null then
        select person_id into new.created_by_person from public.central_core_acting where user_id = auth.uid();
      end if;
    end if;
  else
    new.created_by_user := old.created_by_user;
    new.created_by_person := old.created_by_person;
    if new.person_id <> old.person_id and not public.acts_as(old.person_id) then
      new.person_id := old.person_id;
    end if;
    new.updated_at := now();
  end if;
  if new.done and (tg_op = 'INSERT' or not old.done) then new.done_at := now(); end if;
  if not new.done then new.done_at := null; end if;
  return new;
end $$;
