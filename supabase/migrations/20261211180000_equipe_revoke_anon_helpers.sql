-- (aplicado em 11/12) helpers da Equipe sem acesso anônimo
revoke execute on function public.my_person(), public.is_core(), public.is_pastor(), public.can_manage(uuid), public.team_tasks_guard() from public, anon;
grant execute on function public.my_person(), public.is_core(), public.is_pastor(), public.can_manage(uuid) to authenticated, service_role;
revoke execute on function public.team_tasks_guard() from authenticated;
