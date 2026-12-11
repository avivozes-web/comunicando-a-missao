import { supabase } from '@/lib/supabase'

export type TeamPerson = { id: string; name: string; short_name: string; is_pastor: boolean; core_name: string | null; sort: number; active: boolean }
export type TeamAccess = { manager_id: string; person_id: string }
export type TeamTask = {
  id: string
  person_id: string
  title: string
  description: string | null
  due_date: string | null
  done: boolean
  done_at: string | null
  created_by_person: string | null
  created_by_user: string | null
  copied_task_id: string | null
  copied_date: string | null
  created_at: string
}
export type TeamData = { people: TeamPerson[]; access: TeamAccess[]; tasks: TeamTask[]; counts: Record<string, number> }

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return (result.data ?? []) as T
}

export async function loadTeam(): Promise<TeamData> {
  const [people, access, tasks, counts] = await Promise.all([
    supabase.from('team_people').select('id,name,short_name,is_pastor,core_name,sort,active').eq('active', true).order('sort'),
    supabase.from('team_access').select('manager_id,person_id'),
    supabase.from('team_tasks').select('*').order('due_date', { ascending: true, nullsFirst: false }).order('created_at'),
    supabase.rpc('team_open_counts'),
  ])
  const countRows = check<{ person_id: string; open_count: number }[]>(counts as never)
  return {
    people: check<TeamPerson[]>(people as never),
    access: check<TeamAccess[]>(access as never),
    tasks: check<TeamTask[]>(tasks as never),
    counts: Object.fromEntries(countRows.map((row) => [row.person_id, row.open_count])),
  }
}

export async function saveTeamTask(task: Partial<TeamTask> & { person_id: string; title: string }): Promise<void> {
  const row = {
    person_id: task.person_id,
    title: task.title.trim(),
    description: task.description?.trim() || null,
    due_date: task.due_date || null,
    ...(task.created_by_person !== undefined ? { created_by_person: task.created_by_person } : {}),
  }
  const result = task.id
    ? await supabase.from('team_tasks').update(row).eq('id', task.id).select('id')
    : await supabase.from('team_tasks').insert(row).select('id')
  if (result.error) throw new Error(result.error.message)
  if (!result.data?.length) throw new Error('Sem permissão para salvar essa tarefa.')
}

export async function setTeamTaskDone(id: string, done: boolean): Promise<void> {
  const result = await supabase.from('team_tasks').update({ done }).eq('id', id).select('id')
  if (result.error) throw new Error(result.error.message)
}

export async function markCopied(id: string, taskId: string, date: string): Promise<void> {
  const result = await supabase.from('team_tasks').update({ copied_task_id: taskId, copied_date: date }).eq('id', id)
  if (result.error) throw new Error(result.error.message)
}

export async function removeTeamTask(id: string): Promise<void> {
  const result = await supabase.from('team_tasks').delete().eq('id', id).select('id')
  if (result.error) throw new Error(result.error.message)
  if (!result.data?.length) throw new Error('Só quem criou ou quem cuida dessa pessoa pode apagar.')
}
