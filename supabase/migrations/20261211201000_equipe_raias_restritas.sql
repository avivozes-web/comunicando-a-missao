-- Equipe v3: cada pessoa vê só a própria raia e as raias de quem ela cuida.
-- Pastor vê todo mundo. O login compartilhado Isabelle/Richard vê as duas raias.
-- A opção "Trancada" sai: toda tarefa é visível para quem pode ver a raia.
create or replace function public.team_can_view_person(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null and auth.uid() is not null and (
    public.is_pastor()
    or (public.is_core() and exists (
          select 1 from public.team_people c
           where c.core_name is not null and c.active
             and (c.id = p or exists (select 1 from public.team_access a where a.manager_id = c.id and a.person_id = p))))
    or (not public.is_core() and (
          p = public.my_person()
          or exists (select 1 from public.team_access a where a.manager_id = public.my_person() and a.person_id = p)))
  )
$$;

-- Quem pode receber tarefa: o pastor para todos; os outros para si ou para quem cuidam
-- (login compartilhado: Isabelle, Richard e quem Isabelle cuida).
create or replace function public.acts_as(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null and (
    public.is_pastor()
    or (public.is_core() and exists (
          select 1 from public.team_people c
           where c.core_name is not null and c.active
             and (c.id = p or exists (select 1 from public.team_access a where a.manager_id = c.id and a.person_id = p))))
    or (not public.is_core() and (
          p = public.my_person()
          or exists (select 1 from public.team_access a where a.manager_id = public.my_person() and a.person_id = p)))
  )
$$;

create or replace function public.team_can_see(t public.team_tasks) returns boolean
language sql stable security definer set search_path = public as $$
  select public.team_can_view_person(t.person_id)
$$;

create or replace function public.team_board() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
    'id', t.id, 'person_id', t.person_id,
    'visible', true, 'locked', false,
    'title', t.title, 'description', t.description, 'due_date', t.due_date,
    'done', t.done, 'done_at', t.done_at,
    'created_by_person', t.created_by_person, 'created_by_user', t.created_by_user,
    'copied_task_id', t.copied_task_id, 'copied_date', t.copied_date,
    'created_at', t.created_at,
    'can_edit', public.team_can_edit(t)
  ) order by t.due_date nulls last, t.created_at), '[]'::json)
  from public.team_tasks t
  where auth.uid() is not null
    and (public.my_person() is not null or public.is_core())
    and public.team_can_view_person(t.person_id)
$$;

create or replace function public.team_open_counts() returns table (person_id uuid, open_count int)
language sql stable security definer set search_path = public as $$
  select t.person_id, count(*)::int from public.team_tasks t
   where not t.done and auth.uid() is not null and public.team_can_view_person(t.person_id)
   group by t.person_id
$$;

-- Nomes: só as pessoas cujas raias o login pode ver.
drop policy if exists team_people_read on public.team_people;
create policy team_people_read on public.team_people for select to authenticated
  using (public.team_can_view_person(id));
drop policy if exists team_people_core on public.team_people;
create policy team_people_core_insert on public.team_people for insert to authenticated with check ((select public.is_core()));
create policy team_people_core_update on public.team_people for update to authenticated using ((select public.is_core())) with check ((select public.is_core()));
create policy team_people_core_delete on public.team_people for delete to authenticated using ((select public.is_core()));

drop policy if exists team_access_read on public.team_access;
create policy team_access_read on public.team_access for select to authenticated
  using (public.team_can_view_person(manager_id) and public.team_can_view_person(person_id));
drop policy if exists team_access_core on public.team_access;
create policy team_access_core_insert on public.team_access for insert to authenticated with check ((select public.is_core()));
create policy team_access_core_update on public.team_access for update to authenticated using ((select public.is_core())) with check ((select public.is_core()));
create policy team_access_core_delete on public.team_access for delete to authenticated using ((select public.is_core()));

revoke execute on function public.team_can_view_person(uuid) from public, anon;
grant execute on function public.team_can_view_person(uuid) to authenticated, service_role;
