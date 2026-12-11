-- Aniversários da Agenda: lista própria (nome + dia/mês), porque inclui pessoas que não são da equipe.
-- Todos que entram na Central veem. Gestores (pastor, login Isabelle/Richard, quem cuida de alguém) podem adicionar e editar.
create table if not exists public.team_birthday_list (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  birth_day smallint not null check (birth_day between 1 and 31),
  birth_month smallint not null check (birth_month between 1 and 12),
  created_at timestamptz not null default now()
);
alter table public.team_birthday_list enable row level security;
revoke all on public.team_birthday_list from anon;
grant select, insert, update, delete on public.team_birthday_list to authenticated;
drop policy if exists team_birthday_list_read on public.team_birthday_list;
create policy team_birthday_list_read on public.team_birthday_list for select to authenticated
  using (auth.uid() is not null and (public.my_person() is not null or public.is_core()));
drop policy if exists team_birthday_list_write on public.team_birthday_list;
create policy team_birthday_list_write on public.team_birthday_list for all to authenticated
  using (public.team_is_manager()) with check (public.team_is_manager());

insert into public.team_birthday_list (name, birth_day, birth_month)
select v.name, v.d, v.m from (values
  ('Richard', 12, 1),
  ('Pastor Wesley', 2, 2),
  ('Isabelle', 23, 3),
  ('Pastor Oscar', 29, 3),
  ('Isabely (filha do Pr. Wesley)', 10, 5),
  ('Rosângela', 18, 5),
  ('Mariana', 29, 5),
  ('Hiago', 7, 7),
  ('Luzeni', 3, 12)
) as v(name, d, m)
where not exists (select 1 from public.team_birthday_list b where b.name = v.name);
