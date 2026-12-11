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
  locked: boolean
  visible: boolean
  can_edit: boolean
}
export type TeamData = { people: TeamPerson[]; access: TeamAccess[]; tasks: TeamTask[]; counts: Record<string, number>; managed: string[]; acting: string | null }

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return (result.data ?? []) as T
}

export async function setCoreActing(coreName: string): Promise<void> {
  await supabase.rpc('core_set_acting', { p_core_name: coreName })
}

export async function loadTeam(): Promise<TeamData> {
  const [people, access, board, counts, lanes] = await Promise.all([
    supabase.from('team_people').select('id,name,short_name,is_pastor,core_name,sort,active').eq('active', true).order('sort'),
    supabase.from('team_access').select('manager_id,person_id'),
    supabase.rpc('team_board'),
    supabase.rpc('team_open_counts'),
    supabase.rpc('team_my_lanes'),
  ])
  const countRows = check<{ person_id: string; open_count: number }[]>(counts as never)
  const laneInfo = check<{ managed: string[]; acting: string | null }>(lanes as never)
  return {
    people: check<TeamPerson[]>(people as never),
    access: check<TeamAccess[]>(access as never),
    tasks: check<TeamTask[]>(board as never),
    counts: Object.fromEntries(countRows.map((row) => [row.person_id, row.open_count])),
    managed: laneInfo.managed || [],
    acting: laneInfo.acting || null,
  }
}

export async function saveTeamTask(task: Partial<TeamTask> & { person_id: string; title: string }): Promise<string> {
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
  return (result.data[0] as { id: string }).id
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

export type Suggestion = {
  id: string
  person_id: string
  title: string
  description: string | null
  suggested_date: string
  status: 'pendente' | 'aceita' | 'recusada'
  accepted_date: string | null
  created_by_person: string | null
  created_at: string
}

export async function loadSuggestions(): Promise<Suggestion[]> {
  const r = await supabase.from('team_suggestions').select('id,person_id,title,description,suggested_date,status,accepted_date,created_by_person,created_at').order('created_at', { ascending: false })
  return r.error ? [] : ((r.data as Suggestion[]) || [])
}
export async function suggestTask(personId: string, title: string, description: string, date: string): Promise<void> {
  const r = await supabase.rpc('team_suggest_task', { p_person: personId, p_title: title, p_description: description || null, p_date: date })
  if (r.error) throw new Error(r.error.message)
}
export async function acceptSuggestion(id: string, date: string): Promise<void> {
  const r = await supabase.rpc('team_accept_suggestion', { p_id: id, p_date: date })
  if (r.error) throw new Error(r.error.message)
}
export async function declineSuggestion(id: string): Promise<void> {
  const r = await supabase.rpc('team_decline_suggestion', { p_id: id })
  if (r.error) throw new Error(r.error.message)
}
export type CoreTask = { id: string; title: string; assignee: string; due_date: string; done: boolean }
export async function loadCoreTasks(): Promise<CoreTask[]> {
  const r = await supabase.rpc('team_core_tasks')
  return r.error ? [] : ((r.data as CoreTask[]) || [])
}
