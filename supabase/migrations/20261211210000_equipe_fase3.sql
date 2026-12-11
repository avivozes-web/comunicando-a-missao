-- Equipe fase 3: tarefas para Isabelle/Richard viram sugestões ("Importante" na aba Tarefas);
-- Hiago (cuida de Isabelle e Richard) vê a aba Tarefas só para ler.

create or replace function public.team_can_view_tarefas() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_access a
      join public.team_people p on p.id = a.person_id
     where a.manager_id = public.my_person() and p.core_name is not null and p.active
  )
$$;

do $$
declare t text;
begin
  foreach t in array array['tasks','posts','ideas','fixed_tasks','post_comments','commemorative_dates','commemorative_task_skips','fixed_task_skips','year_dates','year_months'] loop
    execute format('drop policy if exists %I on public.%I', t || '_tarefas_reader', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.team_can_view_tarefas()))', t || '_tarefas_reader', t);
  end loop;
end $$;

create or replace function public.central_whoami() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'user_id', auth.uid(),
    'core', public.is_core(),
    'pastor', public.is_pastor(),
    'tarefas_viewer', public.team_can_view_tarefas(),
    'person_id', p.id, 'name', p.name, 'short_name', p.short_name, 'core_name', p.core_name
  )
  from (select 1) x left join public.team_people p on p.user_id = auth.uid() and p.active
$$;

create table if not exists public.team_suggestions (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.team_people (id) on delete cascade,
  title text not null,
  description text,
  suggested_date date not null,
  status text not null default 'pendente' check (status in ('pendente', 'aceita', 'recusada')),
  accepted_date date,
  task_id uuid,
  created_by_person uuid references public.team_people (id) on delete set null,
  created_by_user uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.team_suggestions enable row level security;
revoke all on public.team_suggestions from anon;
grant select on public.team_suggestions to authenticated;

-- Vê: o login Isabelle/Richard (as duas), quem deu, quem cuida da pessoa, o pastor.
drop policy if exists team_suggestions_read on public.team_suggestions;
create policy team_suggestions_read on public.team_suggestions for select to authenticated
  using (public.is_core() or public.is_pastor() or created_by_user = auth.uid() or public.acts_as(person_id));

create or replace function public.team_suggest_task(p_person uuid, p_title text, p_description text, p_date date) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare sid uuid; core_person uuid;
begin
  if not exists (select 1 from public.team_people where id = p_person and core_name is not null and active) then
    raise exception 'Sugestão só para Isabelle ou Richard.';
  end if;
  -- quem dá: pastor, quem cuida da pessoa; no login compartilhado, só para o Richard (e só a Isabelle cuida dele).
  if public.is_core() then
    select person_id into core_person from public.central_core_acting where user_id = auth.uid();
    if core_person is null then select id into core_person from public.team_people where core_name = 'Isabelle' limit 1; end if;
    if not exists (select 1 from public.team_people where id = p_person and core_name = 'Richard') then
      raise exception 'Para você mesma, use a aba Tarefas.';
    end if;
  elsif not (public.is_pastor() or public.acts_as(p_person)) then
    raise exception 'Sem permissão para dar tarefa a essa pessoa.';
  else
    core_person := public.my_person();
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Escreva o título da tarefa.'; end if;
  if p_date is null then raise exception 'Escolha a data sugerida.'; end if;
  insert into public.team_suggestions (person_id, title, description, suggested_date, created_by_person, created_by_user)
  values (p_person, trim(p_title), nullif(trim(coalesce(p_description, '')), ''), p_date, core_person, auth.uid())
  returning id into sid;
  return sid;
end $$;

-- Aceitar: só o login Isabelle/Richard. Cria a tarefa na aba Tarefas no dia escolhido.
create or replace function public.team_accept_suggestion(p_id uuid, p_date date) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare s public.team_suggestions; tid uuid; who text;
begin
  if not public.is_core() then raise exception 'Só o login da equipe pode adicionar.'; end if;
  select * into s from public.team_suggestions where id = p_id and status = 'pendente';
  if s.id is null then raise exception 'Essa sugestão já foi resolvida.'; end if;
  if p_date is null then raise exception 'Escolha o dia.'; end if;
  select core_name into who from public.team_people where id = s.person_id;
  insert into public.tasks (title, assignee, account, due_date, done, kind, origin_date, badge, note, sort)
  values (s.title, coalesce(who, 'Isabelle'), null, p_date, false, 'adhoc', p_date, 'eventual', s.description, 60)
  returning id into tid;
  update public.team_suggestions set status = 'aceita', accepted_date = p_date, task_id = tid, updated_at = now() where id = p_id;
  return tid;
end $$;

-- Descartar sugestão pendente: quem deu, ou o login Isabelle/Richard.
create or replace function public.team_decline_suggestion(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.team_suggestions set status = 'recusada', updated_at = now()
   where id = p_id and status = 'pendente' and (public.is_core() or created_by_user = auth.uid());
  if not found then raise exception 'Sem permissão ou sugestão já resolvida.'; end if;
end $$;

-- Tarefas da aba Tarefas de Isabelle e Richard, só leitura, para quem pode ver a aba (e o login da equipe).
create or replace function public.team_core_tasks() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', t.id, 'title', t.title, 'assignee', t.assignee, 'due_date', t.due_date, 'done', t.done) order by t.due_date), '[]'::json)
  from public.tasks t
  where public.is_core() or public.is_pastor() or public.team_can_view_tarefas()
$$;

revoke execute on function public.team_can_view_tarefas(), public.team_suggest_task(uuid, text, text, date), public.team_accept_suggestion(uuid, date), public.team_decline_suggestion(uuid), public.team_core_tasks() from public, anon;
grant execute on function public.team_can_view_tarefas(), public.team_suggest_task(uuid, text, text, date), public.team_accept_suggestion(uuid, date), public.team_decline_suggestion(uuid), public.team_core_tasks() to authenticated, service_role;
