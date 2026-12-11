-- Equipe: logins por pessoa (CPF), aba Equipe e RLS por papel.
-- Core = o login compartilhado da equipe (Isabelle/Richard): acesso total, igual antes.
-- Pastor: lê todas as tabelas da Central, sem escrever; na Equipe vê e cria para todos.
-- Membros: só a aba Equipe, com as regras de team_tasks.
-- CPF nunca fica em texto: só o hash sha256('mjcentral:'||cpf) em team_logins (sem acesso pelo app).

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.central_core_users (user_id uuid primary key);
insert into public.central_core_users (user_id) select id from auth.users on conflict do nothing;

create table if not exists public.team_people (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  short_name text not null,
  is_pastor boolean not null default false,
  core_name text,
  user_id uuid unique references auth.users (id) on delete set null,
  sort int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.team_logins (
  person_id uuid primary key references public.team_people (id) on delete cascade,
  cpf_hash text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.team_access (
  manager_id uuid not null references public.team_people (id) on delete cascade,
  person_id uuid not null references public.team_people (id) on delete cascade,
  primary key (manager_id, person_id)
);

create table if not exists public.team_tasks (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.team_people (id) on delete cascade,
  title text not null,
  description text,
  due_date date,
  done boolean not null default false,
  done_at timestamptz,
  created_by_person uuid references public.team_people (id) on delete set null,
  created_by_user uuid default auth.uid(),
  copied_task_id uuid,
  copied_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists team_tasks_person_idx on public.team_tasks (person_id, done, due_date);

create table if not exists public.central_heartbeat (
  id int primary key default 1,
  last_ping timestamptz,
  pings bigint not null default 0
);
insert into public.central_heartbeat (id) values (1) on conflict do nothing;

-- Helpers -------------------------------------------------------------------
create or replace function public.my_person() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.team_people where user_id = auth.uid() and active limit 1
$$;

create or replace function public.is_core() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.central_core_users where user_id = auth.uid())
      or exists (select 1 from public.team_people where user_id = auth.uid() and active and core_name is not null)
$$;

create or replace function public.is_pastor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_people where user_id = auth.uid() and active and is_pastor)
$$;

create or replace function public.can_manage(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_pastor()
      or p = public.my_person()
      or exists (select 1 from public.team_access a where a.manager_id = public.my_person() and a.person_id = p)
$$;

create or replace function public.central_whoami() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'user_id', auth.uid(),
    'core', public.is_core(),
    'pastor', public.is_pastor(),
    'person_id', p.id, 'name', p.name, 'short_name', p.short_name, 'core_name', p.core_name
  )
  from (select 1) x left join public.team_people p on p.user_id = auth.uid() and p.active
$$;

create or replace function public.team_open_counts() returns table (person_id uuid, open_count int)
language sql stable security definer set search_path = public as $$
  select person_id, count(*)::int from public.team_tasks where not done and auth.uid() is not null group by person_id
$$;

create or replace function public.central_ping() returns timestamptz
language sql volatile security definer set search_path = public as $$
  update public.central_heartbeat set last_ping = now(), pings = pings + 1 where id = 1 returning last_ping
$$;

-- Admin (só service role / SQL editor) ---------------------------------------
create or replace function public.central_admin_set_cpf(p_name text, p_cpf text) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); pid uuid;
begin
  if length(d) <> 11 then raise exception 'CPF precisa ter 11 dígitos'; end if;
  select id into pid from public.team_people where name = p_name or short_name = p_name limit 1;
  if pid is null then raise exception 'Pessoa não encontrada: %', p_name; end if;
  insert into public.team_logins (person_id, cpf_hash)
  values (pid, encode(extensions.digest('mjcentral:' || d, 'sha256'), 'hex'))
  on conflict (person_id) do update set cpf_hash = excluded.cpf_hash, created_at = now();
  return 'CPF salvo para ' || p_name || '. Primeiro acesso liberado.';
end $$;

create or replace function public.central_admin_reset_cpf(p_cpf text) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); p record;
begin
  select tp.* into p from public.team_logins l join public.team_people tp on tp.id = l.person_id
   where l.cpf_hash = encode(extensions.digest('mjcentral:' || d, 'sha256'), 'hex');
  if p.id is null then raise exception 'CPF não cadastrado'; end if;
  if p.user_id is not null then
    update public.team_people set user_id = null where id = p.id;
    delete from auth.users where id = p.user_id;
  end if;
  return 'Senha zerada para ' || p.name || '. A pessoa cria uma nova em "Primeiro acesso".';
end $$;

create or replace function public.central_admin_remove_cpf(p_name text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare p record;
begin
  select * into p from public.team_people where name = p_name or short_name = p_name limit 1;
  if p.id is null then raise exception 'Pessoa não encontrada'; end if;
  if p.user_id is not null then
    update public.team_people set user_id = null where id = p.id;
    delete from auth.users where id = p.user_id;
  end if;
  delete from public.team_logins where person_id = p.id;
  return 'CPF e login removidos de ' || p.name;
end $$;

revoke all on function public.central_admin_set_cpf(text, text) from public, anon, authenticated;
revoke all on function public.central_admin_reset_cpf(text) from public, anon, authenticated;
revoke all on function public.central_admin_remove_cpf(text) from public, anon, authenticated;
grant execute on function public.central_admin_set_cpf(text, text) to service_role;
grant execute on function public.central_admin_reset_cpf(text) to service_role;
grant execute on function public.central_admin_remove_cpf(text) to service_role;

revoke all on function public.central_ping() from public, anon, authenticated;
grant execute on function public.central_ping() to anon, authenticated, service_role;
revoke all on function public.central_whoami() from public, anon;
revoke all on function public.team_open_counts() from public, anon;
grant execute on function public.central_whoami() to authenticated;
grant execute on function public.team_open_counts() to authenticated;
revoke all on function public.my_person() from anon;
revoke all on function public.is_core() from anon;
revoke all on function public.is_pastor() from anon;
revoke all on function public.can_manage(uuid) from anon;

-- Guarda de team_tasks: membro não troca o autor; datas automáticas.
create or replace function public.team_tasks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_core() then
      new.created_by_user := auth.uid();
      new.created_by_person := public.my_person();
    else
      new.created_by_user := coalesce(new.created_by_user, auth.uid());
    end if;
  else
    if not public.is_core() then
      new.created_by_user := old.created_by_user;
      new.created_by_person := old.created_by_person;
    end if;
    new.updated_at := now();
  end if;
  if new.done and (tg_op = 'INSERT' or not old.done) then new.done_at := now(); end if;
  if not new.done then new.done_at := null; end if;
  return new;
end $$;
drop trigger if exists team_tasks_guard on public.team_tasks;
create trigger team_tasks_guard before insert or update on public.team_tasks
  for each row execute function public.team_tasks_guard();

-- RLS das tabelas novas -------------------------------------------------------
alter table public.central_core_users enable row level security;
alter table public.team_logins enable row level security;
alter table public.central_heartbeat enable row level security;
alter table public.team_people enable row level security;
alter table public.team_access enable row level security;
alter table public.team_tasks enable row level security;
revoke all on public.central_core_users, public.team_logins, public.central_heartbeat from anon, authenticated;
revoke all on public.team_people, public.team_access, public.team_tasks from anon;
grant select, insert, update, delete on public.team_people, public.team_access, public.team_tasks to authenticated;

drop policy if exists team_people_read on public.team_people;
create policy team_people_read on public.team_people for select to authenticated using (true);
drop policy if exists team_people_core on public.team_people;
create policy team_people_core on public.team_people for all to authenticated using ((select public.is_core())) with check ((select public.is_core()));

drop policy if exists team_access_read on public.team_access;
create policy team_access_read on public.team_access for select to authenticated using (true);
drop policy if exists team_access_core on public.team_access;
create policy team_access_core on public.team_access for all to authenticated using ((select public.is_core())) with check ((select public.is_core()));

drop policy if exists team_tasks_select on public.team_tasks;
create policy team_tasks_select on public.team_tasks for select to authenticated
  using ((select public.is_core()) or public.can_manage(person_id));
drop policy if exists team_tasks_insert on public.team_tasks;
create policy team_tasks_insert on public.team_tasks for insert to authenticated
  with check ((select public.is_core()) or public.can_manage(person_id));
drop policy if exists team_tasks_update on public.team_tasks;
create policy team_tasks_update on public.team_tasks for update to authenticated
  using ((select public.is_core()) or public.can_manage(person_id))
  with check ((select public.is_core()) or public.can_manage(person_id));
drop policy if exists team_tasks_delete on public.team_tasks;
create policy team_tasks_delete on public.team_tasks for delete to authenticated
  using ((select public.is_core()) or created_by_user = auth.uid()
         or (person_id is distinct from public.my_person() and public.can_manage(person_id)));

-- RLS das tabelas da Central: core escreve, pastor só lê ------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'posts','ideas','tasks','fixed_tasks','year_months','year_dates','narrative','reports',
    'follower_snapshots','followers','follower_events','goal_days','goal_config','link_taps',
    'post_comments','report_actions','fixed_task_skips','commemorative_dates','commemorative_task_skips'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_auth_all', t);
    execute format('drop policy if exists %I on public.%I', t || '_core_all', t);
    execute format('drop policy if exists %I on public.%I', t || '_pastor_read', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.is_core())) with check ((select public.is_core()))', t || '_core_all', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_pastor()))', t || '_pastor_read', t);
  end loop;
end $$;

drop policy if exists capas_insert_auth on storage.objects;
drop policy if exists capas_update_auth on storage.objects;
drop policy if exists capas_delete_auth on storage.objects;
create policy capas_insert_auth on storage.objects for insert to authenticated with check (bucket_id = 'capas' and (select public.is_core()));
create policy capas_update_auth on storage.objects for update to authenticated using (bucket_id = 'capas' and (select public.is_core())) with check (bucket_id = 'capas' and (select public.is_core()));
create policy capas_delete_auth on storage.objects for delete to authenticated using (bucket_id = 'capas' and (select public.is_core()));

-- Pessoas e quem cuida de quem ------------------------------------------------
insert into public.team_people (name, short_name, is_pastor, core_name, sort) values
  ('Pastor Wesley', 'Pastor Wesley', true, null, 10),
  ('Isabelle Stewsrt', 'Isabelle', false, 'Isabelle', 20),
  ('Richard Stewsrt', 'Richard', false, 'Richard', 30),
  ('Hiago Sillas', 'Hiago', false, null, 40),
  ('Rosângela', 'Rosângela', false, null, 50),
  ('Mariana Roberto', 'Mariana', false, null, 60),
  ('Nicolas Velozo', 'Nicolas', false, null, 70),
  ('Nádia Velozo', 'Nádia', false, null, 80)
on conflict (name) do nothing;

insert into public.team_access (manager_id, person_id)
select m.id, p.id from (values
  ('Rosângela', 'Mariana Roberto'), ('Rosângela', 'Nádia Velozo'),
  ('Hiago Sillas', 'Isabelle Stewsrt'), ('Hiago Sillas', 'Richard Stewsrt'), ('Hiago Sillas', 'Nicolas Velozo')
) v(mgr, per)
join public.team_people m on m.name = v.mgr join public.team_people p on p.name = v.per
on conflict do nothing;
