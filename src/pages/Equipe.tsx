import { useEffect, useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '@/components/Icon'
import type { Access } from '@/context/AuthContext'
import { addDays, dm, startOfWeek, todayISO, weekdayShort } from '@/lib/dates'
import { loadTeam, setCoreActing, markCopied, removeTeamTask, saveTeamTask, setTeamTaskDone, type TeamData, type TeamPerson, type TeamTask } from '@/lib/team'
import {
  addCheck, canCreateMeeting, deleteMeeting, expandMeetings, loadCandidates, loadChecks, loadMeetings, noteFor, removeCheck, saveMeeting, saveNote, skipOccurrence, toggleCheck,
  type Candidate, type Meeting, type Occurrence, type RepeatKind, type TaskCheck,
} from '@/lib/meetings'

type Props = {
  access: Access
  corePerson?: string | null
  onCopy?: (task: TeamTask, date: string) => Promise<string>
  notify?: (message: string) => void
  onOpenAgenda?: () => void
}

type Draft = { id?: string; person_id: string; title: string; description: string; due_date: string; checks: string[] }
type MeetingDraft = {
  id?: string; title: string; meet_date: string; meet_time: string; place: string; link: string
  repeat_kind: RepeatKind; repeat_until: string; pauta: string; participants: string[]
}

const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

export function repeatLabel(m: Meeting): string {
  if (m.repeat_kind === 'weekly') return `Toda ${WEEKDAY_NAMES[new Date(`${m.meet_date}T12:00:00Z`).getUTCDay()]}`
  if (m.repeat_kind === 'biweekly') return 'A cada 15 dias'
  if (m.repeat_kind === 'monthly') return 'Todo mês'
  return ''
}

export function Equipe({ access, corePerson, onCopy, notify }: Props) {
  const [team, setTeam] = useState<TeamData | null>(null)
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [checks, setChecks] = useState<TaskCheck[]>([])
  const [canMeet, setCanMeet] = useState(false)
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [meetingDraft, setMeetingDraft] = useState<MeetingDraft | null>(null)
  const [openMeeting, setOpenMeeting] = useState<Occurrence | null>(null)
  const [plusOpen, setPlusOpen] = useState(false)
  const [copying, setCopying] = useState<{ task: TeamTask; date: string } | null>(null)
  const [showDone, setShowDone] = useState<Record<string, boolean>>({})
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [showWeek, setShowWeek] = useState(() => new Date(`${todayISO()}T12:00:00Z`).getUTCDay() === 1)
  const [busy, setBusy] = useState(false)
  const toast = notify || ((message: string) => setError(message))

  const actingName = access.core ? (access.coreName || corePerson || 'Isabelle') : null

  async function refresh() {
    try {
      if (actingName) await setCoreActing(actingName).catch(() => undefined)
      const [t, m, c, cm] = await Promise.all([loadTeam(), loadMeetings().catch(() => []), loadChecks().catch(() => []), canCreateMeeting().catch(() => false)])
      setTeam(t); setMeetings(m); setChecks(c); setCanMeet(cm)
      if (cm) setCandidates(await loadCandidates().catch(() => []))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar a equipe.')
    }
  }

  useEffect(() => { void refresh() }, [])

  const me = useMemo(() => {
    if (!team) return null
    if (access.core) {
      const name = access.coreName || corePerson || 'Isabelle'
      return team.people.find((person) => person.core_name === name) || null
    }
    return team.people.find((person) => person.id === access.personId) || null
  }, [team, access, corePerson])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (team) void refresh() }, [actingName])

  function canManage(personId: string): boolean {
    if (!team) return false
    return team.managed.includes(personId)
  }
  function canDelete(task: TeamTask): boolean {
    if (access.userId && task.created_by_user === access.userId) return true
    return Boolean(me && task.person_id !== me.id && canManage(task.person_id))
  }

  if (error && !team) return <p className="err">{error}</p>
  if (!team) return <p className="src">Carregando a equipe…</p>

  // Só a própria raia e as de quem a pessoa cuida (o banco já devolve apenas essas).
  const lanes: TeamPerson[] = [
    ...(me ? [me] : []),
    ...team.people
      .filter((person) => person.id !== me?.id && (access.pastor || access.core || team.managed.includes(person.id)))
      .sort((a, b) => a.short_name.localeCompare(b.short_name, 'pt-BR')),
  ]
  const assignable = lanes.filter((person) => canManage(person.id))
  const nameOf = (id: string | null) => team.people.find((person) => person.id === id)?.short_name || candidates.find((c) => c.id === id)?.short_name || ''
  const today = todayISO()
  const weekEnd = addDays(startOfWeek(today), 6)
  const lastMonday = addDays(startOfWeek(today), -7)
  const lastSunday = addDays(lastMonday, 6)

  // Reuniões: aparecem na raia de cada participante visível.
  const horizon = expandMeetings(meetings, addDays(today, -60), addDays(today, 120))
  // Na raia aparece só a próxima data de cada reunião (as outras ficam na Agenda).
  const meetingsOf = (personId: string) => {
    const seen = new Set<string>()
    return horizon.filter((o) => o.date >= today && (o.meeting.participants.includes(personId) || (o.meeting.participants.length === 0 && o.meeting.created_by_person === personId)))
      .filter((o) => (seen.has(o.meeting.id) ? false : (seen.add(o.meeting.id), true)))
  }
  const myUpcoming = horizon.filter((o) => o.date >= today && me && (o.meeting.participants.includes(me.id) || o.meeting.created_by_person === me.id))
  const nextMeeting = myUpcoming[0] || horizon.find((o) => o.date >= today) || null
  const myToday = me ? team.tasks.filter((t) => t.person_id === me.id && !t.done && t.due_date && t.due_date <= today) : []
  const myMeetToday = me ? meetingsOf(me.id).filter((o) => o.date === today) : []

  function newTask(personId?: string) {
    const target = personId || me?.id || assignable[0]?.id
    if (!target) return
    setPlusOpen(false)
    setDraft({ person_id: target, title: '', description: '', due_date: '', checks: [] })
  }
  function editTask(task: TeamTask) {
    setDraft({ id: task.id, person_id: task.person_id, title: task.title, description: task.description || '', due_date: task.due_date || '', checks: [] })
  }
  function newMeeting() {
    setPlusOpen(false)
    const parts = me ? [me.id] : []
    setMeetingDraft({ title: '', meet_date: today, meet_time: '', place: '', link: '', repeat_kind: 'none', repeat_until: '', pauta: '', participants: parts })
  }
  function editMeeting(m: Meeting) {
    setOpenMeeting(null)
    setMeetingDraft({ id: m.id, title: m.title, meet_date: m.meet_date, meet_time: m.meet_time || '', place: m.place || '', link: m.link || '', repeat_kind: m.repeat_kind, repeat_until: m.repeat_until || '', pauta: m.pauta || '', participants: m.participants })
  }

  async function run(action: () => Promise<void>, ok?: string) {
    setBusy(true)
    try {
      await action()
      await refresh()
      if (ok) toast(ok)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!draft || !draft.title.trim()) { toast('Escreva o título da tarefa.'); return }
    await run(async () => {
      const id = await saveTeamTask({ id: draft.id, person_id: draft.person_id, title: draft.title, description: draft.description, due_date: draft.due_date, ...(draft.id ? {} : { created_by_person: me?.id || null }) })
      let sort = checks.filter((c) => c.task_id === id).length
      for (const title of draft.checks.filter((c) => c.trim())) await addCheck(id, title, sort++)
      setDraft(null)
    }, 'Tarefa salva.')
  }

  async function saveMeetingDraft() {
    if (!meetingDraft || !meetingDraft.title.trim()) { toast('Escreva o título da reunião.'); return }
    if (!meetingDraft.meet_date) { toast('Escolha a data da reunião.'); return }
    if (!meetingDraft.participants.length) { toast('Escolha pelo menos um participante.'); return }
    await run(async () => {
      await saveMeeting({ ...meetingDraft, meet_time: meetingDraft.meet_time || null, repeat_until: meetingDraft.repeat_until || null })
      setMeetingDraft(null)
    }, 'Reunião salva.')
  }

  async function copy() {
    if (!copying || !onCopy) return
    setBusy(true)
    try {
      const taskId = await onCopy(copying.task, copying.date)
      await markCopied(copying.task.id, taskId, copying.date)
      setCopying(null)
      await refresh()
      toast(`Adicionada às suas Tarefas em ${dm(copying.date)}.`)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível adicionar.')
    } finally {
      setBusy(false)
    }
  }

  const groupOf = (task: TeamTask): 'hoje' | 'semana' | 'depois' => {
    if (!task.due_date) return 'depois'
    if (task.due_date <= today) return 'hoje'
    if (task.due_date <= weekEnd) return 'semana'
    return 'depois'
  }
  const GROUPS: { key: 'hoje' | 'semana' | 'depois'; label: string }[] = [
    { key: 'hoje', label: 'Hoje' }, { key: 'semana', label: 'Esta semana' }, { key: 'depois', label: 'Depois' },
  ]

  return (
    <div className="equipe eq2">
      <div className="eq-head eq2-head">
        <div>
          <div className="eyebrow">Equipe</div>
          <h1>{me ? `Olá, ${me.short_name}` : 'Tarefas da equipe'}</h1>
          <div className="eq2-sum">
            <span><Icon name="check" /> {myToday.length === 0 ? 'Nenhuma tarefa para hoje' : `${myToday.length} ${myToday.length === 1 ? 'tarefa' : 'tarefas'} para hoje`}{myMeetToday.length > 0 && ` · ${myMeetToday.length} ${myMeetToday.length === 1 ? 'reunião' : 'reuniões'} hoje`}</span>
            <span><Icon name="users" /> {nextMeeting ? `Próxima reunião: ${nextMeeting.meeting.title} · ${nextMeeting.date === today ? 'hoje' : `${weekdayShort(nextMeeting.date)} ${dm(nextMeeting.date)}`}${nextMeeting.meeting.meet_time ? ` às ${nextMeeting.meeting.meet_time}` : ''}` : 'Nenhuma reunião marcada'}</span>
          </div>
        </div>
      </div>
      {error && <p className="err">{error}</p>}

      <section className="eq2-week">
        <button type="button" className="eq2-week-h" onClick={() => setShowWeek(!showWeek)} aria-expanded={showWeek}>
          <Icon name="chart" /> <span>Resumo da semana</span> <small>{dm(lastMonday)} a {dm(lastSunday)}</small>
          <Icon name={showWeek ? 'chevron' : 'chevronL'} />
        </button>
        {showWeek && (
          <div className="eq2-week-b">
            {lanes.map((person) => {
              const doneLast = team.tasks.filter((t) => t.person_id === person.id && t.done && t.done_at && t.done_at.slice(0, 10) >= lastMonday && t.done_at.slice(0, 10) <= lastSunday)
              const late = team.tasks.filter((t) => t.person_id === person.id && !t.done && t.due_date && t.due_date < today)
              return (
                <div className="eq2-week-p" key={person.id}>
                  <strong>{person.short_name}</strong>
                  <span>{doneLast.length} {doneLast.length === 1 ? 'feita' : 'feitas'} na semana passada</span>
                  <span className={late.length ? 'late' : ''}>{late.length} {late.length === 1 ? 'atrasada' : 'atrasadas'}</span>
                  {doneLast.length > 0 && <ul>{doneLast.map((t) => <li key={t.id}>{t.title}</li>)}</ul>}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="eq-grid">
        {lanes.map((person) => {
          const manages = canManage(person.id)
          const own = person.id === me?.id
          const tasks = team.tasks.filter((task) => task.person_id === person.id)
          const pending = tasks.filter((task) => !task.done)
          const done = tasks.filter((task) => task.done)
          const meets = meetingsOf(person.id)
          const closed = Boolean(collapsed[person.id])
          const lateCount = pending.filter((t) => t.due_date && t.due_date < today).length
          return (
            <section className={`eq-lane eq2-lane${own ? ' mine' : ''}`} key={person.id}>
              <div className="eq-lh">
                <button type="button" className="eq2-fold" onClick={() => setCollapsed({ ...collapsed, [person.id]: !closed })} aria-expanded={!closed}>
                  <Icon name={closed ? 'chevron' : 'chevronL'} />
                  <h2>{own ? `${person.short_name} (você)` : person.short_name}</h2>
                </button>
                {lateCount > 0 && <span className="eq2-late-n">{lateCount} atrasada{lateCount > 1 ? 's' : ''}</span>}
                <span className="pill">{pending.length}</span>
                {manages && <button type="button" className="eq-add" aria-label={`Nova tarefa para ${person.short_name}`} onClick={() => newTask(person.id)}><Icon name="plus" /></button>}
              </div>
              {!closed && (
                <>
                  {pending.length === 0 && meets.length === 0 && <div className="empty">Nenhuma tarefa aberta.</div>}
                  {GROUPS.map((group) => {
                    const list = pending.filter((task) => groupOf(task) === group.key)
                    const mlist = meets.filter((o) => (group.key === 'hoje' ? o.date <= today : group.key === 'semana' ? o.date > today && o.date <= weekEnd : o.date > weekEnd))
                    if (!list.length && !mlist.length) return null
                    return (
                      <div className="eq2-group" key={group.key}>
                        <div className="eq2-gl">{group.label}</div>
                        {mlist.map((o) => <MeetingCard key={`${o.meeting.id}-${o.date}`} occ={o} today={today} onOpen={() => setOpenMeeting(o)} />)}
                        {list.map((task) => (
                          <TaskCard key={task.id} task={task} today={today} checks={checks.filter((c) => c.task_id === task.id)} creator={task.created_by_person === task.person_id ? '' : nameOf(task.created_by_person)} own={own}
                            readOnly={!task.can_edit}
                            onToggle={() => void run(() => setTeamTaskDone(task.id, !task.done))}
                            onEdit={() => editTask(task)}
                            onCopy={own && access.core && onCopy ? () => setCopying({ task, date: task.due_date || today }) : undefined} />
                        ))}
                      </div>
                    )
                  })}
                  {done.length > 0 && (
                    <button type="button" className="eq-done-t" onClick={() => setShowDone({ ...showDone, [person.id]: !showDone[person.id] })}>
                      {showDone[person.id] ? 'Esconder feitas' : `Feitas (${done.length})`}
                    </button>
                  )}
                  {showDone[person.id] && done.map((task) => (
                    <TaskCard key={task.id} task={task} today={today} checks={checks.filter((c) => c.task_id === task.id)} creator={task.created_by_person === task.person_id ? '' : nameOf(task.created_by_person)} own={own}
                      readOnly={!task.can_edit}
                      onToggle={() => void run(() => setTeamTaskDone(task.id, !task.done))}
                      onEdit={() => editTask(task)} />
                  ))}
                </>
              )}
            </section>
          )
        })}
      </div>

      {(assignable.length > 0 || canMeet) && (
        <div className="eq2-fab-wrap">
          {plusOpen && (
            <div className="eq2-fab-menu">
              {assignable.length > 0 && <button type="button" onClick={() => newTask()}><Icon name="check" /> Tarefa</button>}
              {canMeet && <button type="button" onClick={newMeeting}><Icon name="users" /> Reunião</button>}
            </div>
          )}
          <button type="button" className="eq2-fab" aria-label="Criar tarefa ou reunião" onClick={() => (canMeet ? setPlusOpen(!plusOpen) : newTask())}><Icon name="plus" /></button>
        </div>
      )}

      {/* Tarefa */}
      <Dialog open={draft !== null} onOpenChange={(value) => !value && setDraft(null)}>
        <DialogContent>
          {draft && (
            <>
              <div className="mh5">
                <div>
                  <div className="eb">Equipe</div>
                  <DialogTitle className="dlg-title">{draft.id ? 'Editar tarefa' : 'Nova tarefa'}</DialogTitle>
                  <DialogDescription className="dlg-desc">Quem recebe pode editar e marcar como feita.</DialogDescription>
                </div>
                <button type="button" className="xb" onClick={() => setDraft(null)} aria-label="Fechar"><Icon name="x" /></button>
              </div>
              <div className="mb stack">
                <label className="field">Título
                  <input className="inp" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
                </label>
                <label className="field">Descrição
                  <textarea className="inp eq-ta" rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
                </label>
                <div className="form-grid">
                  <label className="field">Data
                    <input className="inp" type="date" value={draft.due_date} onChange={(event) => setDraft({ ...draft, due_date: event.target.value })} />
                  </label>
                  <label className="field">Para quem
                    <select className="sel" value={draft.person_id} disabled={Boolean(draft.id) || assignable.length < 2} onChange={(event) => setDraft({ ...draft, person_id: event.target.value })}>
                      {(draft.id && !assignable.some((p) => p.id === draft.person_id) ? lanes.filter((p) => p.id === draft.person_id) : assignable).map((person) => <option key={person.id} value={person.id}>{person.short_name}</option>)}
                    </select>
                  </label>
                </div>
                <ChecklistEditor taskId={draft.id || null} checks={draft.id ? checks.filter((c) => c.task_id === draft.id) : []} pending={draft.checks}
                  canEdit={!draft.id || Boolean(team.tasks.find((t) => t.id === draft.id)?.can_edit)}
                  onPending={(list) => setDraft({ ...draft, checks: list })} onChanged={() => refresh()} notify={toast} />
              </div>
              <div className="mf">
                {draft.id && (() => {
                  const task = team.tasks.find((item) => item.id === draft.id)
                  return task && canDelete(task) ? <button type="button" className="btn" onClick={() => { if (window.confirm(`Apagar "${task.title}"?`)) void run(async () => { await removeTeamTask(task.id); setDraft(null) }, 'Tarefa apagada.') }}>Apagar</button> : <span />
                })()}
                {!draft.id && <span />}
                <button type="button" className="nx" disabled={busy} onClick={() => void save()}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Reunião */}
      <Dialog open={meetingDraft !== null} onOpenChange={(value) => !value && setMeetingDraft(null)}>
        <DialogContent>
          {meetingDraft && (
            <>
              <div className="mh5">
                <div>
                  <div className="eb">Equipe</div>
                  <DialogTitle className="dlg-title">{meetingDraft.id ? 'Editar reunião' : 'Nova reunião'}</DialogTitle>
                  <DialogDescription className="dlg-desc">A reunião aparece nas tarefas de cada participante.</DialogDescription>
                </div>
                <button type="button" className="xb" onClick={() => setMeetingDraft(null)} aria-label="Fechar"><Icon name="x" /></button>
              </div>
              <div className="mb stack">
                <label className="field">Título
                  <input className="inp" value={meetingDraft.title} onChange={(e) => setMeetingDraft({ ...meetingDraft, title: e.target.value })} />
                </label>
                <div className="form-grid">
                  <label className="field">Data
                    <input className="inp" type="date" value={meetingDraft.meet_date} onChange={(e) => setMeetingDraft({ ...meetingDraft, meet_date: e.target.value })} />
                  </label>
                  <label className="field">Hora
                    <input className="inp" type="time" value={meetingDraft.meet_time} onChange={(e) => setMeetingDraft({ ...meetingDraft, meet_time: e.target.value })} />
                  </label>
                </div>
                <label className="field">Local
                  <input className="inp" value={meetingDraft.place} onChange={(e) => setMeetingDraft({ ...meetingDraft, place: e.target.value })} placeholder="Ex.: Base da Missão" />
                </label>
                <label className="field">Link
                  <input className="inp" value={meetingDraft.link} onChange={(e) => setMeetingDraft({ ...meetingDraft, link: e.target.value })} placeholder="Link da chamada, se for online" />
                </label>
                <div className="field">Participantes
                  <div className="eq2-parts">
                    <button type="button" className={`eq2-part all${candidates.length > 0 && candidates.every((c) => meetingDraft.participants.includes(c.id)) ? ' on' : ''}`}
                      onClick={() => {
                        const all = candidates.every((c) => meetingDraft.participants.includes(c.id))
                        setMeetingDraft({ ...meetingDraft, participants: all ? [] : candidates.map((c) => c.id) })
                      }}><Icon name="users" /> {access.pastor ? 'Toda a equipe' : 'Todos que eu acompanho'}</button>
                    {candidates.map((c) => {
                      const on = meetingDraft.participants.includes(c.id)
                      return <button type="button" key={c.id} className={`eq2-part${on ? ' on' : ''}`} aria-pressed={on}
                        onClick={() => setMeetingDraft({ ...meetingDraft, participants: on ? meetingDraft.participants.filter((id) => id !== c.id) : [...meetingDraft.participants, c.id] })}>{c.short_name}</button>
                    })}
                  </div>
                  {!access.pastor && <small className="eq-hint">Você pode convidar você e quem você acompanha. Para reunir todo mundo, fale com o pastor.</small>}
                </div>
                <div className="form-grid">
                  <label className="field">Repetir
                    <select className="sel" value={meetingDraft.repeat_kind} onChange={(e) => setMeetingDraft({ ...meetingDraft, repeat_kind: e.target.value as RepeatKind })}>
                      <option value="none">Não repete</option>
                      <option value="weekly">Toda semana{meetingDraft.meet_date ? ` (${WEEKDAY_NAMES[new Date(`${meetingDraft.meet_date}T12:00:00Z`).getUTCDay()]})` : ''}</option>
                      <option value="biweekly">A cada 15 dias</option>
                      <option value="monthly">Todo mês</option>
                    </select>
                  </label>
                  {meetingDraft.repeat_kind !== 'none' && (
                    <label className="field">Repetir até (opcional)
                      <input className="inp" type="date" value={meetingDraft.repeat_until} onChange={(e) => setMeetingDraft({ ...meetingDraft, repeat_until: e.target.value })} />
                    </label>
                  )}
                </div>
                <label className="field">Pauta
                  <textarea className="inp eq-ta" rows={3} value={meetingDraft.pauta} onChange={(e) => setMeetingDraft({ ...meetingDraft, pauta: e.target.value })} placeholder="Assuntos da reunião" />
                </label>
              </div>
              <div className="mf">
                {meetingDraft.id ? <button type="button" className="btn" onClick={() => { if (window.confirm('Apagar esta reunião? Se ela se repete, todas as datas saem.')) void run(async () => { await deleteMeeting(meetingDraft.id as string); setMeetingDraft(null) }, 'Reunião apagada.') }}>Apagar</button> : <span />}
                <button type="button" className="nx" disabled={busy} onClick={() => void saveMeetingDraft()}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Detalhe da reunião: pauta e ata */}
      <Dialog open={openMeeting !== null} onOpenChange={(value) => !value && setOpenMeeting(null)}>
        <DialogContent>
          {openMeeting && <MeetingDetail occ={openMeeting} nameOf={nameOf} onEdit={() => editMeeting(openMeeting.meeting)}
            onSkip={() => void run(async () => { await skipOccurrence(openMeeting.meeting.id, openMeeting.date, true); setOpenMeeting(null) }, 'Esta data foi pulada. A série continua.')}
            onSaveNote={(pauta, ata) => run(async () => { await saveNote(openMeeting.meeting, openMeeting.date, pauta, ata); setOpenMeeting(null) }, 'Pauta e ata salvas.')} busy={busy} />}
        </DialogContent>
      </Dialog>

      <Dialog open={copying !== null} onOpenChange={(value) => !value && setCopying(null)}>
        <DialogContent>
          {copying && (
            <>
              <div className="mh5">
                <div>
                  <div className="eb">Adicionar às minhas Tarefas</div>
                  <DialogTitle className="dlg-title">{copying.task.title}</DialogTitle>
                  <DialogDescription className="dlg-desc">Escolha o dia em que ela entra na sua aba Tarefas.</DialogDescription>
                </div>
                <button type="button" className="xb" onClick={() => setCopying(null)} aria-label="Fechar"><Icon name="x" /></button>
              </div>
              <div className="mb stack">
                <label className="field">Dia
                  <input className="inp" type="date" value={copying.date} onChange={(event) => setCopying({ ...copying, date: event.target.value })} />
                </label>
              </div>
              <div className="mf">
                <span />
                <button type="button" className="nx" disabled={busy || !copying.date} onClick={() => void copy()}>Adicionar</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function MeetingCard({ occ, today, onOpen }: { occ: Occurrence; today: string; onOpen: () => void }) {
  const m = occ.meeting
  return (
    <button type="button" className={`eq-task eq2-meet${occ.date < today ? ' past' : ''}`} onClick={onOpen}>
      <span className="eq2-meet-ic"><Icon name="users" /></span>
      <span className="eq-tx">
        <span className="eq-title">{m.title}</span>
        <span className="eq-meta">
          <span className="chip c-gray"><Icon name="cal" /> {occ.date === today ? 'Hoje' : `${weekdayShort(occ.date)} ${dm(occ.date)}`}</span>
          {m.meet_time && <span className="chip c-gray"><Icon name="clock" /> {m.meet_time}</span>}
          {m.repeat_kind !== 'none' && <span className="chip c-gray"><Icon name="repeat" /> {repeatLabel(m)}</span>}
        </span>
      </span>
    </button>
  )
}

function MeetingDetail({ occ, nameOf, onEdit, onSkip, onSaveNote, busy }: {
  occ: Occurrence; nameOf: (id: string | null) => string; onEdit: () => void; onSkip: () => void
  onSaveNote: (pauta: string, ata: string) => Promise<void>; busy: boolean
}) {
  const m = occ.meeting
  const initial = noteFor(m, occ.date)
  const [pauta, setPauta] = useState(initial.pauta)
  const [ata, setAta] = useState(initial.ata)
  const names = m.participants.map((id) => nameOf(id)).filter(Boolean)
  return (
    <>
      <div className="mh5">
        <div>
          <div className="eb">Reunião</div>
          <DialogTitle className="dlg-title">{m.title}</DialogTitle>
          <DialogDescription className="dlg-desc">{weekdayShort(occ.date)} {dm(occ.date)}{m.meet_time ? ` às ${m.meet_time}` : ''}{m.repeat_kind !== 'none' ? ` · ${repeatLabel(m)}` : ''}</DialogDescription>
        </div>
      </div>
      <div className="mb stack">
        {(m.place || m.link) && <p className="eq2-where">{m.place}{m.place && m.link ? ' · ' : ''}{m.link && <a href={m.link} target="_blank" rel="noreferrer">{m.link}</a>}</p>}
        {names.length > 0 && <p className="eq2-where">Participantes: {names.join(', ')}</p>}
        <label className="field">Pauta
          <textarea className="inp eq-ta" rows={3} value={pauta} readOnly={!m.can_edit} onChange={(e) => setPauta(e.target.value)} placeholder={m.can_edit ? 'Assuntos da reunião' : 'Ainda sem pauta.'} />
        </label>
        <label className="field">Ata e decisões
          <textarea className="inp eq-ta" rows={3} value={ata} readOnly={!m.can_edit} onChange={(e) => setAta(e.target.value)} placeholder={m.can_edit ? 'O que foi decidido' : 'Ainda sem ata.'} />
        </label>
      </div>
      <div className="mf eq2-mf">
        <div className="eq2-mf-l">
          {m.can_edit && <button type="button" className="btn" onClick={onEdit}>Editar</button>}
          {m.can_edit && m.repeat_kind !== 'none' && <button type="button" className="btn" onClick={onSkip}>Pular esta data</button>}
        </div>
        {m.can_edit ? <button type="button" className="nx" disabled={busy} onClick={() => void onSaveNote(pauta, ata)}>Salvar</button> : <span />}
      </div>
    </>
  )
}

function ChecklistEditor({ taskId, checks, pending, canEdit, onPending, onChanged, notify }: {
  taskId: string | null; checks: TaskCheck[]; pending: string[]; canEdit: boolean
  onPending: (list: string[]) => void; onChanged: () => Promise<void>; notify: (m: string) => void
}) {
  const [text, setText] = useState('')
  const total = checks.length + pending.length
  const done = checks.filter((c) => c.done).length
  async function add() {
    if (!text.trim()) return
    if (!taskId) { onPending([...pending, text.trim()]); setText(''); return }
    try { await addCheck(taskId, text, checks.length); setText(''); await onChanged() } catch (err) { notify(err instanceof Error ? err.message : 'Não foi possível adicionar.') }
  }
  return (
    <div className="field eq2-checks">
      <span>Checklist {total > 0 && <small>{done} de {total}</small>}</span>
      {total > 0 && <div className="eq2-bar" aria-hidden="true"><i style={{ width: `${Math.round((done / total) * 100)}%` }} /></div>}
      {checks.map((c) => (
        <div className="eq2-check" key={c.id}>
          <button type="button" className={`eq-chk${c.done ? ' on' : ''}`} disabled={!canEdit} aria-label={c.done ? 'Desmarcar' : 'Marcar'} onClick={() => void toggleCheck(c.id, !c.done).then(onChanged)}>{c.done && <Icon name="check" />}</button>
          <span className={c.done ? 'done' : ''}>{c.title}</span>
          {canEdit && <button type="button" className="eq2-x" aria-label="Tirar item" onClick={() => void removeCheck(c.id).then(onChanged)}><Icon name="x" /></button>}
        </div>
      ))}
      {pending.map((title, i) => (
        <div className="eq2-check" key={`p${i}`}>
          <span className="eq-chk" />
          <span>{title}</span>
          <button type="button" className="eq2-x" aria-label="Tirar item" onClick={() => onPending(pending.filter((_, j) => j !== i))}><Icon name="x" /></button>
        </div>
      ))}
      {canEdit && (
        <div className="eq2-addcheck">
          <input className="inp" value={text} placeholder="Novo item" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add() } }} />
          <button type="button" className="btn" onClick={() => void add()}>Adicionar</button>
        </div>
      )}
    </div>
  )
}

function TaskCard({ task, today, checks, creator, own, readOnly, onToggle, onEdit, onCopy }: {
  task: TeamTask; today: string; checks: TaskCheck[]; creator: string; own: boolean; readOnly?: boolean
  onToggle: () => void; onEdit: () => void; onCopy?: () => void
}) {
  const late = !task.done && task.due_date && task.due_date < today
  const doneChecks = checks.filter((c) => c.done).length
  return (
    <div className={`eq-task${task.done ? ' done' : ''}${late ? ' late' : ''}`}>
      <button type="button" disabled={readOnly} className={`eq-chk${task.done ? ' on' : ''}`} aria-label={task.done ? 'Desmarcar' : 'Marcar como feita'} onClick={onToggle}>
        {task.done && <Icon name="check" />}
      </button>
      <div className="eq-tx">
        <button type="button" className="eq-title" disabled={readOnly} onClick={onEdit}>{task.title}</button>
        {task.description && <div className="eq-desc">{task.description}</div>}
        {checks.length > 0 && (
          <div className="eq2-mini"><div className="eq2-bar"><i style={{ width: `${Math.round((doneChecks / checks.length) * 100)}%` }} /></div><small>{doneChecks}/{checks.length}</small></div>
        )}
        <div className="eq-meta">
          {task.due_date && <span className={`chip c-gray${late ? ' eq2-late' : ''}`}><Icon name="cal" /> {dm(task.due_date)}{late ? ' · atrasada' : ''}</span>}
          {creator && !own && <span>por {creator}</span>}
          {creator && own && <span>de {creator}</span>}
          {task.copied_date && <span className="eq-copied">Nas suas Tarefas em {dm(task.copied_date)}</span>}
        </div>
        {onCopy && !task.copied_date && <button type="button" className="eq-copy" onClick={onCopy}>Adicionar às minhas Tarefas</button>}
      </div>
      {!readOnly && <button type="button" className="task-dots" aria-label="Editar" onClick={onEdit}><Icon name="pencil" /></button>}
    </div>
  )
}
