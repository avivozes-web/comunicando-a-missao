-- Datas comemorativas (substituem a Visão 2027): cada data gera duas tarefas,
-- "Preparar arte ou vídeo" (dias de aviso antes) e "Postar hoje" (no dia).
-- Nada é apagado: year_dates e year_months continuam no banco, só saem da navegação.

create table if not exists public.commemorative_dates (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  day integer check (day is null or (day >= 1 and day <= 31)),
  month integer not null check (month >= 1 and month <= 12),
  year integer check (year is null or (year >= 2000 and year <= 2100)),
  note text,
  notice_days integer not null default 7 check (notice_days >= 0 and notice_days <= 365),
  kind text not null default 'data' check (kind in ('data', 'escola', 'missao', 'pausa')),
  source_year_date_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists commemorative_dates_source_unique
  on public.commemorative_dates (source_year_date_id) where source_year_date_id is not null;

drop trigger if exists commemorative_dates_touch on public.commemorative_dates;
create trigger commemorative_dates_touch before update on public.commemorative_dates
for each row execute function public.touch_updated_at();

alter table public.commemorative_dates enable row level security;
drop policy if exists commemorative_dates_auth_all on public.commemorative_dates;
create policy commemorative_dates_auth_all on public.commemorative_dates
  for all to authenticated using (true) with check (true);

-- Tarefas geradas por uma data comemorativa.
alter table public.tasks
  add column if not exists commemorative_id uuid references public.commemorative_dates(id) on delete cascade,
  add column if not exists commemorative_step text check (commemorative_step is null or commemorative_step in ('preparar', 'postar'));

create unique index if not exists tasks_commemorative_unique
  on public.tasks (commemorative_id, commemorative_step, origin_date)
  where commemorative_id is not null;

-- Tarefa apagada à mão não volta sozinha.
create table if not exists public.commemorative_task_skips (
  commemorative_id uuid not null references public.commemorative_dates(id) on delete cascade,
  step text not null,
  origin_date date not null,
  primary key (commemorative_id, step, origin_date)
);
alter table public.commemorative_task_skips enable row level security;
drop policy if exists commemorative_task_skips_auth_all on public.commemorative_task_skips;
create policy commemorative_task_skips_auth_all on public.commemorative_task_skips
  for all to authenticated using (true) with check (true);

create or replace function public.commem_today()
returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- Dia da data no ano y (29/02 em ano comum vira o último dia de fevereiro).
create or replace function public.commem_occurrence(c public.commemorative_dates, y integer)
returns date language sql immutable as $$
  select case when c.day is null then null
    else make_date(y, c.month, 1)
      + (least(c.day, extract(day from (make_date(y, c.month, 1) + interval '1 month' - interval '1 day'))::integer) - 1)
  end
$$;

create or replace function public.materialize_commemorative(p_id uuid, p_from date, p_to date)
returns integer language plpgsql as $$
declare
  c public.commemorative_dates;
  y integer;
  occ date;
  prep date;
  eff date;
  today date := public.commem_today();
  total integer := 0;
  got integer;
begin
  if p_from is null or p_to is null or p_to < p_from then
    return 0;
  end if;
  for c in select * from public.commemorative_dates where day is not null and (p_id is null or id = p_id) loop
    for y in (extract(year from p_from)::integer - 1) .. (extract(year from p_to)::integer + 1) loop
      if c.year is not null and c.year <> y then
        continue;
      end if;
      occ := public.commem_occurrence(c, y);
      if occ < today then
        continue;
      end if;

      -- Postar hoje: no próprio dia da data.
      if occ between p_from and p_to
         and not exists (select 1 from public.commemorative_task_skips s where s.commemorative_id = c.id and s.step = 'postar' and s.origin_date = occ) then
        insert into public.tasks (title, assignee, account, due_date, done, kind, origin_date, note, sort, commemorative_id, commemorative_step)
        values ('Postar hoje: ' || c.title, 'Lídia', null, occ, false, 'generated', occ, c.note, 84, c.id, 'postar')
        on conflict (commemorative_id, commemorative_step, origin_date) where commemorative_id is not null do nothing;
        get diagnostics got = row_count;
        total := total + got;
      end if;

      -- Preparar arte ou vídeo: dias de aviso antes (se já passou, aparece hoje).
      prep := occ - c.notice_days;
      eff := greatest(prep, today);
      if eff between p_from and p_to
         and not exists (select 1 from public.commemorative_task_skips s where s.commemorative_id = c.id and s.step = 'preparar' and s.origin_date = prep) then
        insert into public.tasks (title, assignee, account, due_date, done, kind, origin_date, note, sort, commemorative_id, commemorative_step)
        values ('Preparar arte ou vídeo: ' || c.title || ' (' || to_char(occ, 'DD/MM') || ')', 'Lídia + Isabelle', null, eff, false, 'generated', prep, c.note, 56, c.id, 'preparar')
        on conflict (commemorative_id, commemorative_step, origin_date) where commemorative_id is not null do nothing;
        get diagnostics got = row_count;
        total := total + got;
      end if;
    end loop;
  end loop;
  return total;
end;
$$;

create or replace function public.materialize_commemorative_tasks(p_from date, p_to date)
returns integer language sql as $$
  select public.materialize_commemorative(null, p_from, p_to)
$$;

create or replace function public.commemorative_after_write()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    perform set_config('app.commem_sync', 'on', true);
    delete from public.tasks where commemorative_id = new.id and not done;
    perform set_config('app.commem_sync', 'off', true);
    delete from public.commemorative_task_skips where commemorative_id = new.id;
  end if;
  perform public.materialize_commemorative(new.id, public.commem_today(), public.commem_today() + 400);
  return new;
end;
$$;

drop trigger if exists commemorative_dates_sync on public.commemorative_dates;
create trigger commemorative_dates_sync
after insert or update of title, day, month, year, note, notice_days on public.commemorative_dates
for each row execute function public.commemorative_after_write();

create or replace function public.remember_commemorative_skip()
returns trigger language plpgsql as $$
begin
  if old.commemorative_id is not null
     and old.origin_date is not null
     and coalesce(current_setting('app.commem_sync', true), 'off') <> 'on'
     and exists (select 1 from public.commemorative_dates d where d.id = old.commemorative_id) then
    insert into public.commemorative_task_skips (commemorative_id, step, origin_date)
    values (old.commemorative_id, old.commemorative_step, old.origin_date)
    on conflict do nothing;
  end if;
  return old;
end;
$$;

drop trigger if exists tasks_commem_skip on public.tasks;
create trigger tasks_commem_skip before delete on public.tasks
for each row execute function public.remember_commemorative_skip();

-- "Postar hoje" que ficou para trás não anda para frente sozinho; os outros seguem como antes.
create or replace function public.rollover_tasks(p_today date)
returns void language plpgsql as $$
begin
  if extract(isodow from p_today) in (6, 7) then
    return;
  end if;
  perform set_config('app.rollover', 'on', true);
  update public.tasks
  set due_date = p_today,
      rolled_from = coalesce(rolled_from, due_date)
  where done = false
    and due_date < p_today
    and kind in ('adhoc', 'generated')
    and commemorative_step is distinct from 'postar';
  perform set_config('app.rollover', 'off', true);
end;
$$;

-- Fábrica: gravar e editar deixam de gerar tarefa sozinhos. As que já existem ficam,
-- e só acompanham mudanças do cartão; nenhuma nova é criada.
create or replace function public.upsert_idea_step_task(p_idea public.ideas, p_step text, p_due date)
returns void language plpgsql as $$
declare
  fmt text := coalesce(p_idea.format, 'carrossel');
begin
  if p_due is null then
    return;
  end if;
  update public.tasks
  set title = public.step_prefix(p_step, fmt) || p_idea.title,
      account = p_idea.account,
      due_date = p_due,
      origin_date = p_due,
      idea_id = p_idea.id,
      post_id = coalesce(post_id, p_idea.post_id),
      rolled_from = null
  where step = p_step
    and (
      idea_id = p_idea.id
      or (p_idea.post_id is not null and post_id = p_idea.post_id)
    );
end;
$$;

-- Migração das datas que a Isabelle cadastrou na Visão 2027 (sem apagar a origem).
-- Dias que ela escreveu: 11/07, 31/10, 15/10. Os demais são datas fixas do calendário
-- (8/3, 19/4, 12/10) ou conferidas no calendário de 2027 (Dia das Mães 09/05, Dia dos Pais 08/08).
-- Sem dia definido por ela (Facebook, volta às aulas, matrículas 2028, formatura): ficam
-- sem dia e não geram tarefa até ela escolher o dia.
insert into public.commemorative_dates (title, day, month, year, note, notice_days, kind, source_year_date_id)
select
  case when y.id = 'a6e871f9-df4c-418d-be32-010af5ad2653' then 'Dia Internacional da Mulher' else y.label end,
  case y.id
    when 'a6e871f9-df4c-418d-be32-010af5ad2653' then 8
    when 'b48aac73-6faf-4cce-ae58-b5e20ac72d44' then 19
    when '5c5f425b-5397-5bbb-81fa-3a2d6891ea2e' then 9
    when 'f030f52d-e1dd-43f0-a3f1-74eb32e97739' then 11
    when '2f78d7af-238b-5e36-857c-ecf0f6fcaffd' then 8
    when '141be759-e4a8-4872-8cc3-95dae5e67d54' then 31
    when '5d761af9-5172-51fc-815f-4d2a46b11bca' then 12
    when 'e73db350-6ddd-4ec2-92a2-47a44ea187b9' then 15
    else null
  end,
  y.month,
  y.year,
  case
    when y.id = '5c5f425b-5397-5bbb-81fa-3a2d6891ea2e' then 'Segundo domingo de maio (09/05/2027).'
    when y.id = '2f78d7af-238b-5e36-857c-ecf0f6fcaffd' then 'Segundo domingo de agosto (08/08/2027).'
    when y.detail ~ '^[0-9]{1,2}/[0-9]{1,2}$' then null
    else y.detail
  end,
  7,
  y.kind,
  y.id
from public.year_dates y
where y.year = 2027
on conflict do nothing;
