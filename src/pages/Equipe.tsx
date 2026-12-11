import { useEffect, useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '@/components/Icon'
import type { Access } from '@/context/AuthContext'
import { dm, todayISO } from '@/lib/dates'
import { loadTeam, setCoreActing, markCopied, removeTeamTask, saveTeamTask, setTeamTaskDone, type TeamData, type TeamPerson, type TeamTask } from '@/lib/team'

type Props = {
  access: Access
  corePerson?: string | null
  onCopy?: (task: TeamTask, date: string) => Promise<string>
  notify?: (message: string) => void
}

type Draft = { id?: string; person_id: string; title: string; description: string; due_date: string; locked: boolean; canLock: boolean }

export function Equipe({ access, corePerson, onCopy, notify }: Props) {
  const [team, setTeam] = useState<TeamData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [copying, setCopying] = useState<{ task: TeamTask; date: string } | null>(null)
  const [showDone, setShowDone] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const toast = notify || ((message: string) => setError(message))

  const actingName = access.core ? (access.coreName || corePerson || 'Isabelle') : null

  async function refresh() {
    try {
      if (actingName) await setCoreActing(actingName).catch(() => undefined)
      setTeam(await loadTeam())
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

  // Recarrega quando a troca Isabelle/Richard muda.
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

  const lanes: TeamPerson[] = [
    ...(me ? [me] : []),
    ...team.people.filter((person) => person.id !== me?.id).sort((a, b) => a.short_name.localeCompare(b.short_name, 'pt-BR')),
  ]
  const assignable = lanes.filter((person) => canManage(person.id))
  const nameOf = (id: string | null) => team.people.find((person) => person.id === id)?.short_name || ''
  const today = todayISO()

  function newTask(personId?: string) {
    const target = personId || me?.id || assignable[0]?.id
    if (!target) return
    setDraft({ person_id: target, title: '', description: '', due_date: '', locked: false, canLock: true })
  }

  async function save() {
    if (!draft || !draft.title.trim()) {
      toast('Escreva o título da tarefa.')
      return
    }
    setBusy(true)
    try {
      await saveTeamTask({ ...draft, ...(draft.id ? {} : { created_by_person: me?.id || null }) })
      setDraft(null)
      await refresh()
      toast('Tarefa salva.')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setBusy(false)
    }
  }

  async function toggle(task: TeamTask) {
    try {
      await setTeamTaskDone(task.id, !task.done)
      await refresh()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível marcar.')
    }
  }

  async function remove(task: TeamTask) {
    if (!window.confirm(`Apagar "${task.title}"?`)) return
    try {
      await removeTeamTask(task.id)
      setDraft(null)
      await refresh()
      toast('Tarefa apagada.')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível apagar.')
    }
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

  return (
    <div className="equipe">
      <div className="eq-head">
        <div>
          <div className="eyebrow">Equipe</div>
          <h1>{me ? `Olá, ${me.short_name}` : 'Tarefas da equipe'}</h1>
          <div className="sub">{access.pastor ? 'Você vê e cria tarefas para toda a equipe.' : 'Aqui ficam as suas tarefas e as de quem você acompanha.'}</div>
        </div>
        {assignable.length > 0 && <button type="button" className="btn pri" onClick={() => newTask()}><Icon name="plus" /> Nova tarefa</button>}
      </div>
      {error && <p className="err">{error}</p>}
      <div className="eq-grid">
        {lanes.map((person) => {
          const manages = canManage(person.id)
          const own = person.id === me?.id
          const tasks = team.tasks.filter((task) => task.person_id === person.id)
          const pending = tasks.filter((task) => !task.done)
          const done = tasks.filter((task) => task.done)
          return (
            <section className={`eq-lane${own ? ' mine' : ''}`} key={person.id}>
              <div className="eq-lh">
                <h2>{own ? `${person.short_name} (você)` : person.short_name}</h2>
                <span className="pill">{pending.length}</span>
                {manages && <button type="button" className="eq-add" aria-label={`Nova tarefa para ${person.short_name}`} onClick={() => newTask(person.id)}><Icon name="plus" /></button>}
              </div>
              {pending.length === 0 && <div className="empty">Nenhuma tarefa aberta.</div>}
              {pending.map((task) => (<div key={task.id} className="eq-slot">
                {!task.visible ? <LockedCard done={task.done} /> : <TaskCard task={task} today={today} creator={task.created_by_person === task.person_id ? '' : nameOf(task.created_by_person)} own={own}
                  readOnly={!task.can_edit}
                  onToggle={() => void toggle(task)}
                  onEdit={() => setDraft({ id: task.id, person_id: task.person_id, title: task.title, description: task.description || '', due_date: task.due_date || '', locked: Boolean(task.locked), canLock: task.can_edit })}
                  onCopy={own && access.core && onCopy ? () => setCopying({ task, date: task.due_date || today }) : undefined} />}
                </div>
              ))}
              {done.length > 0 && (
                <button type="button" className="eq-done-t" onClick={() => setShowDone({ ...showDone, [person.id]: !showDone[person.id] })}>
                  {showDone[person.id] ? 'Esconder feitas' : `Feitas (${done.length})`}
                </button>
              )}
              {showDone[person.id] && done.map((task) => (<div key={task.id} className="eq-slot">
                {!task.visible ? <LockedCard done={task.done} /> : <TaskCard task={task} today={today} creator={task.created_by_person === task.person_id ? '' : nameOf(task.created_by_person)} own={own}
                  readOnly={!task.can_edit}
                  onToggle={() => void toggle(task)}
                  onEdit={() => setDraft({ id: task.id, person_id: task.person_id, title: task.title, description: task.description || '', due_date: task.due_date || '', locked: Boolean(task.locked), canLock: task.can_edit })} />}
                </div>
              ))}
            </section>
          )
        })}
      </div>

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
                  {draft.canLock && (
                    <div className="field">Quem vê
                      <div className="eq-lockpick" role="group" aria-label="Aberta ou trancada">
                        <button type="button" className={!draft.locked ? 'on' : ''} onClick={() => setDraft({ ...draft, locked: false })}>Aberta</button>
                        <button type="button" className={draft.locked ? 'on' : ''} onClick={() => setDraft({ ...draft, locked: true })}><Icon name="lock" /> Trancada</button>
                      </div>
                      <small className="eq-hint">{draft.locked ? 'Só quem recebe, quem criou, quem cuida da pessoa e o pastor veem. Os outros veem só um cadeado.' : 'Todo mundo da Equipe vê esta tarefa.'}</small>
                    </div>
                  )}
                  <label className="field">Para quem
                    <select className="sel" value={draft.person_id} disabled={Boolean(draft.id) || assignable.length < 2} onChange={(event) => setDraft({ ...draft, person_id: event.target.value })}>
                      {assignable.map((person) => <option key={person.id} value={person.id}>{person.short_name}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              <div className="mf">
                {draft.id && (() => {
                  const task = team.tasks.find((item) => item.id === draft.id)
                  return task && canDelete(task) ? <button type="button" className="btn" onClick={() => void remove(task)}>Apagar</button> : <span />
                })()}
                {!draft.id && <span />}
                <button type="button" className="nx" disabled={busy} onClick={() => void save()}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </>
          )}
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

function LockedCard({ done }: { done: boolean }) {
  return (
    <div className={`eq-task eq-hidden${done ? ' done' : ''}`}>
      <Icon name="lock" />
      <span>Tarefa trancada{done ? ' (feita)' : ''}</span>
    </div>
  )
}

function TaskCard({ task, today, creator, own, readOnly, onToggle, onEdit, onCopy }: {
  task: TeamTask; today: string; creator: string; own: boolean; readOnly?: boolean
  onToggle: () => void; onEdit: () => void; onCopy?: () => void
}) {
  const late = !task.done && task.due_date && task.due_date < today
  return (
    <div className={`eq-task${task.done ? ' done' : ''}${late ? ' late' : ''}`}>
      <button type="button" disabled={readOnly} className={`eq-chk${task.done ? ' on' : ''}`} aria-label={task.done ? 'Desmarcar' : 'Marcar como feita'} onClick={onToggle}>
        {task.done && <Icon name="check" />}
      </button>
      <div className="eq-tx">
        <button type="button" className="eq-title" disabled={readOnly} onClick={onEdit}>{task.title}{task.locked && <span className="eq-lk" title="Trancada"><Icon name="lock" /></span>}</button>
        {task.description && <div className="eq-desc">{task.description}</div>}
        <div className="eq-meta">
          {task.due_date && <span className="chip c-gray"><Icon name="cal" /> {dm(task.due_date)}</span>}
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
