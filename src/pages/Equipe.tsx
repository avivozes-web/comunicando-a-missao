import { useEffect, useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '@/components/Icon'
import type { Access } from '@/context/AuthContext'
import { addDays, dm, longDate, startOfWeek, todayISO, weekdayShort } from '@/lib/dates'
import { loadTeam, setCoreActing, markCopied, removeTeamTask, saveTeamTask, setTeamTaskDone, loadSuggestions, suggestTask, declineSuggestion, loadCoreTasks, type Suggestion, type CoreTask, type TeamData, type TeamPerson, type TeamTask } from '@/lib/team'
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
  canOpenTarefas?: boolean
  onOpenTarefas?: (who: 'Isabelle' | 'Richard') => void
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

export function Equipe({ access, corePerson, onCopy, notify, canOpenTarefas, onOpenTarefas }: Props) {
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
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [coreTasks, setCoreTasks] = useState<CoreTask[]>([])
  const [openPerson, setOpenPerson] = useState<string | null>(null)
  const toast = notify || ((message: string) => setError(message))

  const actingName = access.core ? (access.coreName || corePerson || 'Isabelle') : null

  async function refresh() {
    try {
      if (actingName) await setCoreActing(actingName).catch(() => undefined)
      const [t, m, c, cm, sg, ct] = await Promise.all([loadTeam(), loadMeetings().catch(() => []), loadChecks().catch(() => []), canCreateMeeting().catch(() => false), loadSuggestions().catch(() => []), loadCoreTasks().catch(() => [])])
      setTeam(t); setMeetings(m); setChecks(c); setCanMeet(cm); setSuggestions(sg); setCoreTasks(ct)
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
  // O login compartilhado (Isabelle/Richard) não sugere tarefa para si mesmo: usa a aba Tarefas.
  const assignable = lanes.filter((person) => canManage(person.id) && !(access.core && me && person.id === me.id && person.core_name))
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
    const target = personId || (me && assignable.some((p) => p.id === me.id) ? me.id : assignable[0]?.id) || me?.id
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
    const target = team?.people.find((person) => person.id === draft.person_id)
    if (!draft.id && target?.core_name) {
      if (!draft.due_date) { toast('Escolha a data sugerida.'); return }
      await run(async () => {
        await suggestTask(draft.person_id, draft.title, draft.description, draft.due_date)
        setDraft(null)
      }, `Sugestão enviada para ${target.short_name}. Aparece como "Importante" na aba Tarefas.`)
      return
    }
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

  const isCorePerson = (person: TeamPerson) => Boolean(person.core_name)
  const coreTasksOf = (person: TeamPerson) => coreTasks.filter((t) => (person.core_name === 'Richard' ? /richard/i.test(t.assignee || '') : true))
  const todayCount = (person: TeamPerson) => isCorePerson(person)
    ? coreTasksOf(person).filter((t) => !t.done && t.due_date === today).length
    : team.tasks.filter((t) => t.person_id === person.id && !t.done && t.due_date && t.due_date <= today).length
  const lateCountOf = (person: TeamPerson) => isCorePerson(person)
    ? coreTasksOf(person).filter((t) => !t.done && t.due_date < today).length
    : team.tasks.filter((t) => t.person_id === person.id && !t.done && t.due_date && t.due_date < today).length
  const others = lanes.filter((person) => person.id !== me?.id)
  const opened = openPerson ? lanes.find((person) => person.id === openPerson) || null : null
  const focus = opened || me || lanes[0] || null

  function openCard(person: TeamPerson) {
    if (isCorePerson(person) && canOpenTarefas && onOpenTarefas && person.core_name) { onOpenTarefas(person.core_name === 'Richard' ? 'Richard' : 'Isabelle'); return }
    setOpenPerson(person.id)
  }

  const sugList = (person: TeamPerson) => {
    const sug = suggestions.filter((x) => x.person_id === person.id && x.status !== 'recusada')
    if (!sug.length) return null
    return (
      <div className="eq3-sug">
        <div className="eq2-gl">Tarefas sugeridas</div>
        {sug.map((x) => (
          <div className="eq3-sug-i" key={x.id}>
            <span><strong>{x.title}</strong><small>{x.status === 'aceita' && x.accepted_date ? `Aceita, no dia ${dm(x.accepted_date)}` : `Esperando resposta · sugerida para ${dm(x.suggested_date)}`}{x.created_by_person && x.created_by_person !== me?.id ? ` · de ${nameOf(x.created_by_person)}` : ''}</small></span>
            {x.status === 'pendente' && (access.core || x.created_by_person === me?.id) && (
              <button type="button" className="btn" onClick={() => { if (window.confirm('Cancelar esta sugestão?')) void run(() => declineSuggestion(x.id), 'Sugestão cancelada.') }}>Cancelar</button>
            )}
          </div>
        ))}
      </div>
    )
  }

  const renderDay = (person: TeamPerson, opts: { back?: boolean }) => {
    const own = person.id === me?.id
    const manages = canManage(person.id)
    const core = isCorePerson(person)
    const tasks = team.tasks.filter((task) => task.person_id === person.id)
    const pending = tasks.filter((task) => !task.done)
    const done = tasks.filter((task) => task.done)
    const meets = meetingsOf(person.id)
    const meetsToday = meets.filter((o) => o.date === today)
    const todayTasks = pending.filter((task) => task.due_date && task.due_date <= today)
    const later = pending.filter((task) => !(task.due_date && task.due_date <= today))
    const sug = core ? suggestions.filter((x) => x.person_id === person.id && x.status !== 'recusada') : []
    const card = (task: TeamTask) => (
      <TaskCard key={task.id} task={task} today={today} checks={checks.filter((c) => c.task_id === task.id)} creator={task.created_by_person === task.person_id ? '' : nameOf(task.created_by_person)} own={own}
        readOnly={!task.can_edit}
        onToggle={() => void run(() => setTeamTaskDone(task.id, !task.done))}
        onEdit={() => editTask(task)}
        onCopy={own && access.core && onCopy ? () => setCopying({ task, date: task.due_date || today }) : undefined} />
    )
    const summary = `${todayTasks.length === 0 ? 'Nenhuma tarefa para hoje' : `${todayTasks.length} ${todayTasks.length === 1 ? 'tarefa' : 'tarefas'} para hoje`}${meetsToday.length ? ` · ${meetsToday.length} ${meetsToday.length === 1 ? 'reunião' : 'reuniões'} hoje` : ''}`
    return (
      <div className="eq3-day" key={person.id}>
        {opts.back && <button type="button" className="btn eq3-back" onClick={() => setOpenPerson(null)}><Icon name="chevronL" /> Voltar para a equipe</button>}
        <div className="hero eq3-hero">
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div className="eyebrow">{longDate(today)}</div>
            <h1>{opts.back ? person.short_name : `Olá, ${person.short_name}`}</h1>
            <div className="resumo-k">Resumo do dia</div>
            <div className="resumo">{core ? `${person.short_name} usa a aba Tarefas.` : summary}</div>
          </div>
          <div className="actions">
            {core && canOpenTarefas && onOpenTarefas && person.core_name && (
              <button type="button" className="btn" onClick={() => onOpenTarefas(person.core_name === 'Richard' ? 'Richard' : 'Isabelle')}><Icon name="list" /> Ver tarefas</button>
            )}
            {manages && (!core || !access.core || person.core_name === 'Richard') && (
              <button type="button" className="btn pri" onClick={() => newTask(person.id)}><Icon name="plus" /> {core ? 'Sugerir tarefa' : 'Tarefa'}</button>
            )}
          </div>
        </div>

        {core ? (
          <section className="card secbox eq3-core">
            <p className="eq3-core-t">As tarefas de {person.short_name} ficam na aba Tarefas.</p>
            {canOpenTarefas && onOpenTarefas && person.core_name && (
              <button type="button" className="btn pri" onClick={() => onOpenTarefas(person.core_name === 'Richard' ? 'Richard' : 'Isabelle')}><Icon name="list" /> Ver tarefas</button>
            )}
            {sugList(person)}
          </section>
        ) : (
          <>
            <div className="hojebox">
              <div className="ht">
                <h2><Icon name="sun" /> Hoje · {weekdayShort(today)} {dm(today)}</h2>
                <span className="pill">{todayTasks.length + meetsToday.length} {todayTasks.length + meetsToday.length === 1 ? 'item' : 'itens'}</span>
              </div>
              <div className="eq3-list">
                {meetsToday.map((o) => <MeetingCard key={`${o.meeting.id}-${o.date}`} occ={o} today={today} onOpen={() => setOpenMeeting(o)} />)}
                {todayTasks.map(card)}
                {todayTasks.length === 0 && meetsToday.length === 0 && <div className="eq3-none">Nada pendente hoje.</div>}
              </div>
            </div>
            <section className="card secbox eq3-rest">
              <div className="bh"><h2>Próximas tarefas</h2><span className="pill">{later.length}</span></div>
              <div className="eq3-list">
                {meets.filter((o) => o.date > today).map((o) => <MeetingCard key={`${o.meeting.id}-${o.date}`} occ={o} today={today} onOpen={() => setOpenMeeting(o)} />)}
                {later.map(card)}
                {later.length === 0 && meets.filter((o) => o.date > today).length === 0 && <div className="empty">Nenhuma tarefa para os próximos dias.</div>}
              </div>
              {done.length > 0 && (
                <button type="button" className="eq-done-t" onClick={() => setShowDone({ ...showDone, [person.id]: !showDone[person.id] })}>
                  {showDone[person.id] ? 'Esconder feitas' : `Feitas (${done.length})`}
                </button>
              )}
              {showDone[person.id] && <div className="eq3-list">{done.map(card)}</div>}
            </section>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="equipe eq2 eq3">
      {error && <p className="err">{error}</p>}
      {focus && renderDay(focus, { back: Boolean(opened) })}

      {!opened && others.length > 0 && (
        <section className="eq3-team">
          <h2>Minha equipe</h2>
          <div className="eq3-cards">
            {others.map((person) => {
              const core = isCorePerson(person)
              const goesTarefas = core && canOpenTarefas && onOpenTarefas
              return (
                <div className="eq3-card" key={person.id}>
                  <button type="button" className="eq3-card-main" onClick={() => openCard(person)}>
                    <strong>{person.short_name}</strong>
                    {goesTarefas
                      ? <span className="eq3-ver"><Icon name="list" /> Ver tarefas</span>
                      : <span className="eq3-counts"><span>{todayCount(person)} hoje</span><span className={lateCountOf(person) ? 'late' : ''}>{lateCountOf(person)} atrasada{lateCountOf(person) === 1 ? '' : 's'}</span></span>}
                  </button>
                  {canManage(person.id) && (!core || !access.core || person.core_name === 'Richard') && (
                    <button type="button" className="eq-add" aria-label={`${core ? 'Sugerir tarefa' : 'Nova tarefa'} para ${person.short_name}`} onClick={() => newTask(person.id)}><Icon name="plus" /></button>
                  )}
                </div>
              )
            })}
          </div>
          {others.filter(isCorePerson).map((person) => { const l = sugList(person); return l ? <div className="card secbox eq3-sugcard" key={`s${person.id}`}><strong>{person.short_name}</strong>{l}</div> : null })}
        </section>
      )}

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

      {(assignable.length > 0 || canMeet) && (
        <div className="eq2-fab-wrap">
          {plusOpen && (
            <div className="eq2-fab-menu">
              {assignable.length > 0 && <button type="button" onClick={() => newTask(opened?.id)}><Icon name="check" /> Tarefa</button>}
              {canMeet && <button type="button" onClick={newMeeting}><Icon name="users" /> Reunião</button>}
            </div>
          )}
          <button type="button" className="eq2-fab" aria-label="Criar tarefa ou reunião" onClick={() => (canMeet ? setPlusOpen(!plusOpen) : newTask(opened?.id))}><Icon name="plus" /></button>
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
                  <label className="field">{!draft.id && team.people.find((person) => person.id === draft.person_id)?.core_name ? 'Data sugerida' : 'Data'}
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
