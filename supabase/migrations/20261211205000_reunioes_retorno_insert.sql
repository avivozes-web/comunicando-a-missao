-- Corrige a criação de reunião: a leitura da linha recém-criada (insert ... select) não achava a própria linha
-- dentro da função. Agora a regra de leitura usa direto quem criou.
drop policy if exists team_meetings_read on public.team_meetings;
create policy team_meetings_read on public.team_meetings for select to authenticated
  using (
    public.is_pastor()
    or created_by_user = auth.uid()
    or exists (select 1 from public.team_meeting_people mp where mp.meeting_id = team_meetings.id and public.team_can_view_person(mp.person_id))
  );
