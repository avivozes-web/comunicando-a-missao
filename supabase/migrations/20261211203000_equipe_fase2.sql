-- Equipe fase 2: reuniões (com repetição e datas puladas), pauta e ata, checklist nas tarefas, aniversários.
-- Visibilidade igual à v3: cada pessoa vê só o que é da própria raia ou das raias de quem ela cuida; pastor vê tudo;
-- login compartilhado Isabelle/Richard vê as duas raias.

alter table public.team_people add column if not exists birth_day smallint check (birth_day between 1 and 31);
alter table public.team_people add column if not exists birth_month smallint check (birth_month between 1 and 12);

-- Gestores: pastor, login compartilhado, ou quem cuida de alguém.
create or replace function public.team_is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_pastor() or public.is_core()
      or exists (select 1 from public.team_access a where a.manager_id = public.my_person())
$$;

create table if not exists public.team_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  meet_date date not null,
  meet_time time,
  place text,
  link text,
  repeat_kind text not null default 'none' check (repeat_kind in ('none', 'weekly', 'biweekly', 'monthly')),
  repeat_weekday smallint check (repeat_weekday between 0 and 6),
  repeat_until date,
  pauta text,
  ata text,
  created_by_person uuid references public.team_people (id) on delete set null,
  created_by_user uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.team_meeting_people (
  meeting_id uuid not null references public.team_meetings (id) on delete cascade,
  person_id uuid not null references public.team_people (id) on delete cascade,
  primary key (meeting_id, person_id)
);
create table if not exists public.team_meeting_skips (
  meeting_id uuid not null references public.team_meetings (id) on delete cascade,
  skip_date date not null,
  primary key (meeting_id, skip_date)
);
create table if not exists public.team_meeting_notes (
  meeting_id uuid not null references public.team_meetings (id) on delete cascade,
  occ_date date not null,
  pauta text,
  ata text,
  updated_at timestamptz not null default now(),
  primary key (meeting_id, occ_date)
);
create table if not exists public.team_task_checks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.team_tasks (id) on delete cascade,
  title text not null,
  done boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create or replace function public.team_meeting_visible(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_meetings x where x.id = m and (
    public.is_pastor()
    or (x.created_by_user = auth.uid() and not public.is_core())
    or (public.is_core() and x.created_by_user = auth.uid())
    or exists (select 1 from public.team_meeting_people mp where mp.meeting_id = m and public.team_can_view_person(mp.person_id))
  ))
$$;

create or replace function public.team_meeting_can_edit(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.team_is_manager() and exists (select 1 from public.team_meetings x where x.id = m and (
    public.is_pastor()
    or x.created_by_user = auth.uid()
    or exists (select 1 from public.team_meeting_people mp where mp.meeting_id = m and public.acts_as(mp.person_id))
  ))
$$;

alter table public.team_meetings enable row level security;
alter table public.team_meeting_people enable row level security;
alter table public.team_meeting_skips enable row level security;
alter table public.team_meeting_notes enable row level security;
alter table public.team_task_checks enable row level security;
revoke all on public.team_meetings, public.team_meeting_people, public.team_meeting_skips, public.team_meeting_notes, public.team_task_checks from anon;
grant select, insert, update, delete on public.team_meetings, public.team_meeting_people, public.team_meeting_skips, public.team_meeting_notes, public.team_task_checks to authenticated;

drop policy if exists team_meetings_read on public.team_meetings;
create policy team_meetings_read on public.team_meetings for select to authenticated using (public.team_meeting_visible(id));
drop policy if exists team_meetings_insert on public.team_meetings;
create policy team_meetings_insert on public.team_meetings for insert to authenticated with check (public.team_is_manager());
drop policy if exists team_meetings_update on public.team_meetings;
create policy team_meetings_update on public.team_meetings for update to authenticated using (public.team_meeting_can_edit(id)) with check (public.team_meeting_can_edit(id));
drop policy if exists team_meetings_delete on public.team_meetings;
create policy team_meetings_delete on public.team_meetings for delete to authenticated using (public.team_meeting_can_edit(id));

-- Participantes: só aparecem os que o login pode ver (ou todos, para quem edita a reunião).
drop policy if exists team_meeting_people_read on public.team_meeting_people;
create policy team_meeting_people_read on public.team_meeting_people for select to authenticated
  using (public.team_meeting_visible(meeting_id) and (public.team_can_view_person(person_id) or public.team_meeting_can_edit(meeting_id)));
drop policy if exists team_meeting_people_write on public.team_meeting_people;
create policy team_meeting_people_insert on public.team_meeting_people for insert to authenticated
  with check (public.team_is_manager() and (public.is_pastor() or public.acts_as(person_id) or public.team_meeting_can_edit(meeting_id)));
create policy team_meeting_people_delete on public.team_meeting_people for delete to authenticated
  using (public.team_meeting_can_edit(meeting_id));

drop policy if exists team_meeting_skips_read on public.team_meeting_skips;
create policy team_meeting_skips_read on public.team_meeting_skips for select to authenticated using (public.team_meeting_visible(meeting_id));
create policy team_meeting_skips_write on public.team_meeting_skips for all to authenticated
  using (public.team_meeting_can_edit(meeting_id)) with check (public.team_meeting_can_edit(meeting_id));

drop policy if exists team_meeting_notes_read on public.team_meeting_notes;
create policy team_meeting_notes_read on public.team_meeting_notes for select to authenticated using (public.team_meeting_visible(meeting_id));
create policy team_meeting_notes_write on public.team_meeting_notes for all to authenticated
  using (public.team_meeting_can_edit(meeting_id)) with check (public.team_meeting_can_edit(meeting_id));

-- Checklist: quem vê a tarefa vê a lista; quem pode editar a tarefa mexe na lista.
create policy team_task_checks_read on public.team_task_checks for select to authenticated
  using (exists (select 1 from public.team_tasks t where t.id = task_id and public.team_can_view_person(t.person_id)));
create policy team_task_checks_write on public.team_task_checks for all to authenticated
  using (exists (select 1 from public.team_tasks t where t.id = task_id and public.team_can_edit(t)))
  with check (exists (select 1 from public.team_tasks t where t.id = task_id and public.team_can_edit(t)));

create or replace function public.team_meetings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by_user := auth.uid();
    if not public.is_core() then new.created_by_person := public.my_person();
    elsif new.created_by_person is null then
      select person_id into new.created_by_person from public.central_core_acting where user_id = auth.uid();
      if new.created_by_person is null then select id into new.created_by_person from public.team_people where core_name = 'Isabelle' limit 1; end if;
    end if;
  else
    new.created_by_user := old.created_by_user;
    new.created_by_person := old.created_by_person;
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists team_meetings_guard on public.team_meetings;
create trigger team_meetings_guard before insert or update on public.team_meetings for each row execute function public.team_meetings_guard();

-- Reuniões visíveis, com participantes (filtrados), datas puladas e pautas/atas por data.
create or replace function public.team_meetings_list() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
    'id', m.id, 'title', m.title, 'meet_date', m.meet_date, 'meet_time', to_char(m.meet_time, 'HH24:MI'),
    'place', m.place, 'link', m.link, 'repeat_kind', m.repeat_kind, 'repeat_weekday', m.repeat_weekday, 'repeat_until', m.repeat_until,
    'pauta', m.pauta, 'ata', m.ata, 'created_by_person', m.created_by_person,
    'can_edit', public.team_meeting_can_edit(m.id),
    'participants', coalesce((select json_agg(mp.person_id) from public.team_meeting_people mp
        where mp.meeting_id = m.id and (public.team_can_view_person(mp.person_id) or public.team_meeting_can_edit(m.id))), '[]'::json),
    'skips', coalesce((select json_agg(s.skip_date) from public.team_meeting_skips s where s.meeting_id = m.id), '[]'::json),
    'notes', coalesce((select json_agg(json_build_object('occ_date', n.occ_date, 'pauta', n.pauta, 'ata', n.ata)) from public.team_meeting_notes n where n.meeting_id = m.id), '[]'::json)
  ) order by m.meet_date, m.meet_time), '[]'::json)
  from public.team_meetings m
  where auth.uid() is not null and public.team_meeting_visible(m.id)
$$;

-- Pessoas que podem ser convidadas: o pastor todas; gestores, eles e quem cuidam.
create or replace function public.team_meeting_candidates() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', p.id, 'short_name', p.short_name) order by p.short_name), '[]'::json)
  from public.team_people p
  where p.active and public.team_is_manager() and (public.is_pastor() or public.acts_as(p.id))
$$;

create or replace function public.team_can_create_meeting() returns boolean
language sql stable security definer set search_path = public as $$ select public.team_is_manager() $$;

-- Aniversários das pessoas visíveis.
create or replace function public.team_birthdays() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', p.id, 'short_name', p.short_name, 'birth_day', p.birth_day, 'birth_month', p.birth_month) order by p.short_name), '[]'::json)
  from public.team_people p where p.active and public.team_can_view_person(p.id)
$$;

create or replace function public.team_set_birthday(p_person uuid, p_day int, p_month int) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not (public.team_is_manager() and (public.is_pastor() or public.acts_as(p_person) or public.team_can_view_person(p_person))) then
    raise exception 'Sem permissão para mudar este aniversário.';
  end if;
  update public.team_people set birth_day = p_day, birth_month = p_month where id = p_person;
end $$;

revoke execute on function public.team_is_manager(), public.team_meeting_visible(uuid), public.team_meeting_can_edit(uuid), public.team_meetings_guard(), public.team_meetings_list(), public.team_meeting_candidates(), public.team_can_create_meeting(), public.team_birthdays(), public.team_set_birthday(uuid, int, int) from public, anon;
grant execute on function public.team_is_manager(), public.team_meeting_visible(uuid), public.team_meeting_can_edit(uuid), public.team_meetings_list(), public.team_meeting_candidates(), public.team_can_create_meeting(), public.team_birthdays(), public.team_set_birthday(uuid, int, int) to authenticated, service_role;
