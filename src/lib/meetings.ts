import { supabase } from '@/lib/supabase'
import { addDays, daysBetween, parseISO, weekdayIndex } from '@/lib/dates'

export type RepeatKind = 'none' | 'weekly' | 'biweekly' | 'monthly'
export type MeetingNote = { occ_date: string; pauta: string | null; ata: string | null }
export type Meeting = {
  id: string
  title: string
  meet_date: string
  meet_time: string | null
  place: string | null
  link: string | null
  repeat_kind: RepeatKind
  repeat_weekday: number | null
  repeat_until: string | null
  pauta: string | null
  ata: string | null
  created_by_person: string | null
  can_edit: boolean
  participants: string[]
  skips: string[]
  notes: MeetingNote[]
}
export type Occurrence = { meeting: Meeting; date: string }
export type Candidate = { id: string; short_name: string }
export type Birthday = { id: string; name: string; birth_day: number; birth_month: number }
export type TaskCheck = { id: string; task_id: string; title: string; done: boolean; sort: number }

function check<T>(result: { data: unknown; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

export async function loadMeetings(): Promise<Meeting[]> {
  return check<Meeting[]>(await supabase.rpc('team_meetings_list')) || []
}
export async function canCreateMeeting(): Promise<boolean> {
  const r = await supabase.rpc('team_can_create_meeting')
  return !r.error && r.data === true
}
export async function loadCandidates(): Promise<Candidate[]> {
  const r = await supabase.rpc('team_meeting_candidates')
  return r.error ? [] : ((r.data as Candidate[]) || [])
}
export async function loadBirthdays(): Promise<Birthday[]> {
  const r = await supabase.from('team_birthday_list').select('id,name,birth_day,birth_month').order('birth_month').order('birth_day')
  return r.error ? [] : ((r.data as Birthday[]) || [])
}
export async function saveBirthday(b: { id?: string; name: string; birth_day: number; birth_month: number }): Promise<void> {
  const row = { name: b.name.trim(), birth_day: b.birth_day, birth_month: b.birth_month }
  const r = b.id
    ? await supabase.from('team_birthday_list').update(row).eq('id', b.id).select('id')
    : await supabase.from('team_birthday_list').insert(row).select('id')
  if (r.error) throw new Error(r.error.message)
  if (!r.data?.length) throw new Error('Sem permissão para mudar aniversários.')
}
export async function deleteBirthday(id: string): Promise<void> {
  const r = await supabase.from('team_birthday_list').delete().eq('id', id).select('id')
  if (r.error) throw new Error(r.error.message)
  if (!r.data?.length) throw new Error('Sem permissão para mudar aniversários.')
}

export async function isManager(): Promise<boolean> {
  const r = await supabase.rpc('team_is_manager')
  return !r.error && r.data === true
}

export type MeetingInput = {
  id?: string
  title: string
  meet_date: string
  meet_time: string | null
  place: string | null
  link: string | null
  repeat_kind: RepeatKind
  repeat_until: string | null
  pauta: string | null
  participants: string[]
}

export async function saveMeeting(input: MeetingInput): Promise<string> {
  const row = {
    title: input.title.trim(),
    meet_date: input.meet_date,
    meet_time: input.meet_time || null,
    place: input.place?.trim() || null,
    link: input.link?.trim() || null,
    repeat_kind: input.repeat_kind,
    repeat_weekday: weekdayIndex(input.meet_date),
    repeat_until: input.repeat_kind === 'none' ? null : input.repeat_until || null,
    pauta: input.pauta?.trim() || null,
  }
  let id = input.id
  if (id) {
    const r = await supabase.from('team_meetings').update(row).eq('id', id).select('id')
    if (r.error) throw new Error(r.error.message)
    if (!r.data?.length) throw new Error('Sem permissão para editar esta reunião.')
    const d = await supabase.from('team_meeting_people').delete().eq('meeting_id', id)
    if (d.error) throw new Error(d.error.message)
  } else {
    const r = await supabase.from('team_meetings').insert(row).select('id')
    if (r.error) throw new Error(r.error.message)
    if (!r.data?.length) throw new Error('Sem permissão para criar reunião.')
    id = (r.data[0] as { id: string }).id
  }
  if (input.participants.length) {
    const p = await supabase.from('team_meeting_people').insert(input.participants.map((person_id) => ({ meeting_id: id, person_id })))
    if (p.error) throw new Error(p.error.message)
  }
  return id as string
}

export async function deleteMeeting(id: string): Promise<void> {
  const r = await supabase.from('team_meetings').delete().eq('id', id).select('id')
  if (r.error) throw new Error(r.error.message)
  if (!r.data?.length) throw new Error('Sem permissão para apagar esta reunião.')
}

export async function skipOccurrence(id: string, date: string, skip: boolean): Promise<void> {
  const r = skip
    ? await supabase.from('team_meeting_skips').insert({ meeting_id: id, skip_date: date })
    : await supabase.from('team_meeting_skips').delete().eq('meeting_id', id).eq('skip_date', date)
  if (r.error) throw new Error(r.error.message)
}

export async function saveNote(meeting: Meeting, date: string, pauta: string, ata: string): Promise<void> {
  if (meeting.repeat_kind === 'none') {
    const r = await supabase.from('team_meetings').update({ pauta: pauta.trim() || null, ata: ata.trim() || null }).eq('id', meeting.id).select('id')
    if (r.error) throw new Error(r.error.message)
    if (!r.data?.length) throw new Error('Só quem organiza a reunião pode escrever a pauta e a ata.')
    return
  }
  const r = await supabase.from('team_meeting_notes').upsert({ meeting_id: meeting.id, occ_date: date, pauta: pauta.trim() || null, ata: ata.trim() || null, updated_at: new Date().toISOString() })
  if (r.error) throw new Error(r.error.message)
}

export function noteFor(meeting: Meeting, date: string): { pauta: string; ata: string } {
  if (meeting.repeat_kind === 'none') return { pauta: meeting.pauta || '', ata: meeting.ata || '' }
  const n = meeting.notes.find((note) => note.occ_date === date)
  return { pauta: n?.pauta || (date === meeting.meet_date ? meeting.pauta || '' : ''), ata: n?.ata || '' }
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

// Datas da reunião entre from e to (inclusive), sem as datas puladas.
export function occurrences(meeting: Meeting, from: string, to: string, includeSkipped = false): string[] {
  const out: string[] = []
  const start = meeting.meet_date
  const end = meeting.repeat_until && meeting.repeat_until < to ? meeting.repeat_until : to
  const push = (d: string) => { if (d >= start && d >= from && d <= end && (includeSkipped || !meeting.skips.includes(d))) out.push(d) }
  if (meeting.repeat_kind === 'none') { push(start); return out }
  if (meeting.repeat_kind === 'weekly' || meeting.repeat_kind === 'biweekly') {
    const step = meeting.repeat_kind === 'weekly' ? 7 : 14
    let d = start
    if (from > start) {
      const gap = daysBetween(start, from)
      d = addDays(start, Math.ceil(gap / step) * step)
    }
    while (d <= end) { push(d); d = addDays(d, step) }
    return out
  }
  // monthly: mesmo dia do mês da primeira data (ou último dia, em meses curtos)
  const base = parseISO(start)
  const day = base.getUTCDate()
  let y = base.getUTCFullYear()
  let m = base.getUTCMonth() + 1
  for (let i = 0; i < 600; i++) {
    const dd = Math.min(day, daysInMonth(y, m))
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
    if (iso > end) break
    push(iso)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

export function expandMeetings(meetings: Meeting[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = []
  for (const meeting of meetings) for (const date of occurrences(meeting, from, to)) out.push({ meeting, date })
  return out.sort((a, b) => (a.date + (a.meeting.meet_time || '')).localeCompare(b.date + (b.meeting.meet_time || '')))
}

// Checklist
export async function loadChecks(): Promise<TaskCheck[]> {
  const r = await supabase.from('team_task_checks').select('id,task_id,title,done,sort').order('sort').order('created_at')
  return r.error ? [] : ((r.data as TaskCheck[]) || [])
}
export async function addCheck(taskId: string, title: string, sort: number): Promise<void> {
  const r = await supabase.from('team_task_checks').insert({ task_id: taskId, title: title.trim(), sort })
  if (r.error) throw new Error(r.error.message)
}
export async function toggleCheck(id: string, done: boolean): Promise<void> {
  const r = await supabase.from('team_task_checks').update({ done }).eq('id', id)
  if (r.error) throw new Error(r.error.message)
}
export async function removeCheck(id: string): Promise<void> {
  const r = await supabase.from('team_task_checks').delete().eq('id', id)
  if (r.error) throw new Error(r.error.message)
}
