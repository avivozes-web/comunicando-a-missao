import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import { dm } from '@/lib/dates'
import { acceptSuggestion, loadSuggestions, loadTeam, setCoreActing, type Suggestion, type TeamPerson } from '@/lib/team'
import { expandMeetings, loadMeetings, type Occurrence } from '@/lib/meetings'

// Cartões "Importante": tarefas que alguém deu para Isabelle ou Richard, esperando ela encaixar num dia.
export function SugestoesImportantes({ person, readOnly, onAdded }: { person: 'Isabelle' | 'Richard'; readOnly: boolean; onAdded: () => Promise<void> | void }) {
  const [items, setItems] = useState<Suggestion[]>([])
  const [people, setPeople] = useState<TeamPerson[]>([])
  const [changing, setChanging] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    await setCoreActing(person).catch(() => undefined)
    const [s, t] = await Promise.all([loadSuggestions(), loadTeam().catch(() => null)])
    setItems(s)
    if (t) setPeople(t.people)
  }
  useEffect(() => { void refresh() }, [person])

  const meId = people.find((p) => p.core_name === person)?.id
  const pending = items.filter((s) => s.status === 'pendente' && s.person_id === meId)
  if (!pending.length) return null
  const giver = (s: Suggestion) => people.find((p) => p.id === s.created_by_person)?.short_name || 'Alguém da equipe'

  async function add(s: Suggestion, date: string) {
    if (!date) return
    setBusy(true)
    try {
      await acceptSuggestion(s.id, date)
      setChanging((c) => { const n = { ...c }; delete n[s.id]; return n })
      await refresh()
      await onAdded()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível adicionar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="imp" aria-label="Importante">
      {pending.map((s) => (
        <div className="imp-card" key={s.id}>
          <div className="imp-k"><Icon name="flag" /> Importante</div>
          <h3>{giver(s)} deu essa tarefa pra você</h3>
          <div className="imp-title">{s.title}</div>
          {s.description && <p className="imp-desc">{s.description}</p>}
          <p className="imp-date">Sugeriu encaixar no dia {dm(s.suggested_date)}.</p>
          {!readOnly && (
            <div className="imp-actions">
              {changing[s.id] === undefined ? (
                <>
                  <button type="button" className="btn pri" disabled={busy} onClick={() => void add(s, s.suggested_date)}>Adicionar nesse dia</button>
                  <button type="button" className="btn" disabled={busy} onClick={() => setChanging({ ...changing, [s.id]: s.suggested_date })}>Mudar data</button>
                </>
              ) : (
                <>
                  <input className="inp" type="date" value={changing[s.id]} onChange={(e) => setChanging({ ...changing, [s.id]: e.target.value })} aria-label="Novo dia" />
                  <button type="button" className="btn pri" disabled={busy || !changing[s.id]} onClick={() => void add(s, changing[s.id])}>Adicionar</button>
                  <button type="button" className="btn" onClick={() => setChanging((c) => { const n = { ...c }; delete n[s.id]; return n })}>Voltar</button>
                </>
              )}
            </div>
          )}
        </div>
      ))}
      {error && <p className="err">{error}</p>}
    </section>
  )
}

// Reuniões de Isabelle/Richard (aba Tarefas, só leitura).
export function useCoreMeetings(person: 'Isabelle' | 'Richard') {
  const [occ, setOcc] = useState<Occurrence[]>([])
  useEffect(() => {
    let alive = true
    async function load() {
      await setCoreActing(person).catch(() => undefined)
      const [meetings, team] = await Promise.all([loadMeetings().catch(() => []), loadTeam().catch(() => null)])
      const id = team?.people.find((p) => p.core_name === person)?.id
      const all = expandMeetings(meetings, '2020-01-01', '2035-12-31')
      if (alive) setOcc(id ? all.filter((o) => o.meeting.participants.includes(id)) : [])
    }
    void load()
    return () => { alive = false }
  }, [person])
  return occ
}

export function MeetingLine({ occ }: { occ: Occurrence }) {
  const m = occ.meeting
  return (
    <div className="meet-line">
      <Icon name="users" />
      <span><strong>{m.title}</strong>{m.meet_time ? ` · ${m.meet_time}` : ''}{m.place ? ` · ${m.place}` : ''}</span>
    </div>
  )
}
