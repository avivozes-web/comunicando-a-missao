import { addDays, asDate, todayISO } from './dates'
import { supabase } from './supabase'
import type { Assignees, Bundle, CommemorativeDate, GoalConfig, Idea, Narrative, Post, PostComment, ReportAction, Task, YearDate, YearMonth } from './types'
import { EMPTY_BUNDLE } from './types'

function asBundle(rows: Record<string, unknown[]>): Bundle {
  const goal = (rows.goal_config?.[0] || null) as GoalConfig | null
  const narrative = (rows.narrative?.[0] || { body: '', updated_by: null }) as Narrative
  return {
    posts: ((rows.posts || []) as Post[]).map(normalizePost),
    ideas: (rows.ideas || []).map((row) => normalizeIdea(row as Idea)),
    fixed_tasks: (rows.fixed_tasks || []) as Bundle['fixed_tasks'],
    tasks: ((rows.tasks || []) as Task[]).map(normalizeTask),
    year_months: (rows.year_months || []) as YearMonth[],
    year_dates: (rows.year_dates || []) as YearDate[],
    commemorative_dates: ((rows.commemorative_dates || []) as CommemorativeDate[]).map(normalizeCommemorative),
    narrative,
    reports: (rows.reports || []) as Bundle['reports'],
    snapshots: (rows.snapshots || []) as Bundle['snapshots'],
    followers: (rows.followers || []) as Bundle['followers'],
    events: (rows.events || []) as Bundle['events'],
    goal_days: (rows.goal_days || []) as Bundle['goal_days'],
    goal_config: goal,
    link_taps: (rows.link_taps || []) as Bundle['link_taps'],
    comments: (rows.post_comments || []) as PostComment[],
    report_actions: ((rows.report_actions || []) as ReportAction[]).map((row) => ({
      ...row,
      action_date: asDate(row.action_date),
    })),
  }
}

async function table(name: string, order?: string) {
  let query = supabase.from(name).select('*')
  if (order) query = query.order(order)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data || []
}

export function normalizeCommemorative(row: CommemorativeDate): CommemorativeDate {
  return {
    id: row.id,
    title: row.title,
    day: row.day ?? null,
    month: row.month,
    year: row.year ?? null,
    note: row.note ?? null,
    notice_days: row.notice_days ?? 7,
    kind: row.kind || 'data',
  }
}

function missingRpc(message: string): boolean {
  return /function|schema|does not exist|404/i.test(message)
}


export function normalizeIdea(row: Partial<Idea> & { id: string; status?: string }): Idea {
  const raw = String(row.status || 'ideia')
  const status = (raw === 'publicada' ? 'postado' : raw) as Idea['status']
  return {
    id: row.id,
    account: row.account === 'missao' ? 'missao' : 'escola',
    title: row.title || '',
    body: row.body || '',
    format: row.format || 'carrossel',
    tags: row.tags || [],
    status,
    suggested_date: row.suggested_date ?? null,
    heart: Boolean(row.heart),
    updated_by: row.updated_by ?? null,
    updated_at: row.updated_at ?? null,
    course: row.course ?? null,
    script_url: row.script_url ?? null,
    archived: Boolean(row.archived),
    post_id: row.post_id ?? null,
    record_date: row.record_date ?? null,
    edit_date: row.edit_date ?? null,
  }
}

let readOnlyMode = false
export function setReadOnly(value: boolean) {
  readOnlyMode = value
}

export async function loadBundle(): Promise<Bundle> {
  const today = todayISO()
  const horizon = addDays(today, 21)
  const [{ error: rollError }, { error: matError }] = readOnlyMode
    ? [{ error: null }, { error: null }]
    : await Promise.all([
      supabase.rpc('rollover_tasks', { p_today: today }),
      supabase.rpc('materialize_fixed_tasks', { p_from: today, p_to: horizon }),
    ])
  if (!readOnlyMode) await supabase.rpc('materialize_commemorative_tasks', { p_from: today, p_to: addDays(today, 400) })
  if ((rollError && !missingRpc(rollError.message)) || (matError && !missingRpc(matError.message))) {
    // The list still loads if a helper was not created yet.
  }
  const [
    posts, ideas, fixed_tasks, tasks, year_months, year_dates, narrative,
    reports, snapshots, followers, events, goal_days, goal_config, link_taps,
    post_comments, report_actions, commemorative_dates,
  ] = await Promise.all([
    table('posts', 'scheduled_date'),
    table('ideas', 'updated_at'),
    table('fixed_tasks', 'sort'),
    table('tasks', 'due_date'),
    table('year_months', 'month'),
    table('year_dates', 'month'),
    table('narrative'),
    table('reports', 'period_start'),
    table('follower_snapshots', 'snapshot_date'),
    table('followers', 'arroba'),
    table('follower_events', 'event_date'),
    table('goal_days', 'day'),
    table('goal_config'),
    table('link_taps', 'day'),
    table('post_comments', 'created_at'),
    table('report_actions', 'action_date'),
    table('commemorative_dates', 'month'),
  ])
  return asBundle({
    posts, ideas, fixed_tasks, tasks, year_months, year_dates, narrative,
    reports, snapshots, followers, events, goal_days, goal_config, link_taps,
    post_comments, report_actions, commemorative_dates,
  })
}

export async function savePost(post: Post, assignees?: Assignees): Promise<void> {
  const { error } = await supabase.from('posts').upsert(post)
  if (error) throw new Error(error.message)
  if (!assignees) return
  const { data, error: taskError } = await supabase.from('tasks').select('*').eq('post_id', post.id)
  if (taskError) throw new Error(taskError.message)
  for (const task of (data || []) as Task[]) {
    if (!task.step || !assignees[task.step] || assignees[task.step] === task.assignee) continue
    const { error: updateError } = await supabase.from('tasks').update({ assignee: assignees[task.step] }).eq('id', task.id)
    if (updateError) throw new Error(updateError.message)
  }
}

export async function removePost(id: string): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export async function uploadCover(postId: string, file: File): Promise<string> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `${postId}/${Date.now()}.${ext}`
  const { error } = await supabase.storage.from('capas').upload(path, file, {
    upsert: true,
    contentType: file.type || 'image/jpeg',
  })
  if (error) throw new Error(error.message)
  const { data } = supabase.storage.from('capas').getPublicUrl(path)
  const { error: updateError } = await supabase.from('posts').update({ cover_url: data.publicUrl }).eq('id', postId)
  if (updateError) throw new Error(updateError.message)
  return data.publicUrl
}

export async function saveIdea(idea: Idea): Promise<void> {
  const { error } = await supabase.from('ideas').upsert({ ...idea, updated_at: new Date().toISOString() })
  if (error) throw new Error(error.message)
}

export async function removeIdea(id: string): Promise<void> {
  const { error } = await supabase.from('ideas').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

function normalizePost(post: Post): Post {
  return {
    ...post,
    scheduled_date: asDate(post.scheduled_date),
    legenda_whatsapp: post.legenda_whatsapp ?? null,
    ready_checks: post.ready_checks || {},
    cover_thumb_url: post.cover_thumb_url ?? null,
  }
}

function normalizeTask(task: Task): Task {
  return {
    ...task,
    due_date: asDate(task.due_date),
    origin_date: task.origin_date ? asDate(task.origin_date) : null,
    rolled_from: task.rolled_from ? asDate(task.rolled_from) : null,
    note: task.note ?? null,
    idea_id: task.idea_id ?? null,
  }
}

export async function saveTask(task: Task): Promise<void> {
  const row = normalizeTask(task)
  if (!row.due_date) throw new Error('A tarefa precisa de uma data.')
  const { error } = await supabase.from('tasks').upsert(row)
  if (error) throw new Error(error.message)
}

export async function saveComment(comment: PostComment): Promise<void> {
  const { error } = await supabase.from('post_comments').insert({
    id: comment.id,
    post_id: comment.post_id,
    idea_id: comment.idea_id,
    body: comment.body,
    author: comment.author,
    kind: comment.kind,
  })
  if (error) throw new Error(error.message)
}

export async function linkReportAction(id: string, taskId: string): Promise<void> {
  const { error } = await supabase.from('report_actions').update({ task_id: taskId }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function setTaskDone(id: string, done: boolean): Promise<void> {
  const { error } = await supabase.from('tasks').update({ done }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function removeTask(id: string): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// Apagar de vez: a tarefa fixa para de se repetir e some deste dia em diante (as feitas ficam).
export async function stopFixedTask(fixedId: string, from: string): Promise<void> {
  const { error } = await supabase.from('fixed_tasks').update({ active: false }).eq('id', fixedId)
  if (error) throw new Error(error.message)
  const { error: deleteError } = await supabase.from('tasks').delete()
    .eq('fixed_task_id', fixedId).eq('done', false).gte('origin_date', from)
  if (deleteError) throw new Error(deleteError.message)
}

export async function saveMonth(row: YearMonth): Promise<void> {
  const { error } = await supabase.from('year_months').upsert(row)
  if (error) throw new Error(error.message)
}

export async function saveYearDate(row: YearDate): Promise<void> {
  const { error } = await supabase.from('year_dates').upsert(row)
  if (error) throw new Error(error.message)
}

export async function removeYearDate(id: string): Promise<void> {
  const { error } = await supabase.from('year_dates').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export async function saveCommemorative(row: CommemorativeDate): Promise<void> {
  const { error } = await supabase.from('commemorative_dates').upsert(normalizeCommemorative(row))
  if (error) throw new Error(error.message)
}

export async function removeCommemorative(id: string): Promise<void> {
  const { error } = await supabase.from('commemorative_dates').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// Cria as tarefas das datas comemorativas de uma semana qualquer. Devolve quantas criou.
export async function materializeCommemorative(from: string, to: string): Promise<number> {
  const { data, error } = await supabase.rpc('materialize_commemorative_tasks', { p_from: from, p_to: to })
  if (error) throw new Error(error.message)
  return Number(data) || 0
}

export async function saveNarrative(narrative: Narrative): Promise<void> {
  const { error } = await supabase.from('narrative').upsert({ id: 1, ...narrative })
  if (error) throw new Error(error.message)
}

export async function saveGoalNotes(account: string, notes: GoalConfig['notes']): Promise<void> {
  const { error } = await supabase.from('goal_config').update({ notes }).eq('account', account)
  if (error) throw new Error(error.message)
}

export function emptyBundle(): Bundle {
  return structuredClone(EMPTY_BUNDLE)
}
