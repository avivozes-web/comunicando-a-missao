import { useEffect, useMemo, useState } from 'react'
import { Icon } from '@/components/Icon'
import type { Access } from '@/context/AuthContext'
import { dm, MONTHS_FULL, parseISO, todayISO, weekdayShort } from '@/lib/dates'
import { loadTeam, setCoreActing, type TeamData } from '@/lib/team'
import { expandMeetings, isManager, deleteBirthday, loadBirthdays, loadMeetings, saveBirthday, type Birthday, type Meeting } from '@/lib/meetings'

type Props = { access: Access; corePerson?: string | null; notify?: (message: string) => void }

const WD = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

function monthDays(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= count; d++) cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  while (cells.length % 7) cells.push(null)
  return cells
}

export function Agenda({ access, corePerson, notify }: Props) {
  const today = todayISO()
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [month, setMonth] = useState(Number(today.slice(5, 7)))
  const [selected, setSelected] = useState(today)
  const [team, setTeam] = useState<TeamData | null>(null)
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [birthdays, setBirthdays] = useState<Birthday[]>([])
  const [manager, setManager] = useState(false)
  const [editBirth, setEditBirth] = useState(false)
  const [newB, setNewB] = useState({ name: '', day: '', month: '' })
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    try {
      if (access.core) await setCoreActing(access.coreName || corePerson || 'Isabelle').catch(() => undefined)
      const [t, m, b, mg] = await Promise.all([loadTeam(), loadMeetings(), loadBirthdays(), isManager()])
      setTeam(t); setMeetings(m); setBirthdays(b); setManager(mg)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar a agenda.')
    }
  }
  useEffect(() => { void refresh() }, [access.coreName, corePerson])

  const cells = useMemo(() => monthDays(year, month), [year, month])
  const from = `${year}-${String(month).padStart(2, '0')}-01`
  const to = cells.filter(Boolean).slice(-1)[0] as string
  const occ = useMemo(() => expandMeetings(meetings, from, to), [meetings, from, to])
  const missingLater = ['Nicolas', 'Nádia'].filter((n) => !birthdays.some((b) => b.name.toLowerCase().startsWith(n.toLowerCase())))
  const nameOf = (id: string) => team?.people.find((p) => p.id === id)?.short_name || ''

  function shift(delta: number) {
    let m = month + delta
    let y = year
    if (m < 1) { m = 12; y -= 1 }
    if (m > 12) { m = 1; y += 1 }
    setMonth(m); setYear(y)
  }

  const tasksOn = (d: string) => (team?.tasks || []).filter((t) => t.due_date === d)
  const meetsOn = (d: string) => occ.filter((o) => o.date === d)
  const birthOn = (d: string) => birthdays.filter((b) => b.birth_day === Number(d.slice(8, 10)) && b.birth_month === Number(d.slice(5, 7)))

  return (
    <div className="equipe ag">
      <div className="eq-head">
        <div>
          <div className="eyebrow">Equipe</div>
          <h1>Agenda</h1>
          <div className="sub">Reuniões, prazos das tarefas e aniversários da equipe.</div>
        </div>
      </div>
      {error && <p className="err">{error}</p>}
      <section className="card secbox ag-card">
        <div className="ag-nav">
          <button type="button" className="btn" onClick={() => shift(-1)} aria-label="Mês anterior"><Icon name="chevronL" /></button>
          <h2>{MONTHS_FULL[month - 1]} {year}</h2>
          <button type="button" className="btn" onClick={() => shift(1)} aria-label="Próximo mês"><Icon name="chevron" /></button>
          <button type="button" className="btn" onClick={() => { setYear(Number(today.slice(0, 4))); setMonth(Number(today.slice(5, 7))); setSelected(today) }}>Hoje</button>
        </div>
        <div className="ag-grid ag-wd">{WD.map((w) => <span key={w}>{w}</span>)}</div>
        <div className="ag-grid">
          {cells.map((d, i) => d ? (
            <button type="button" key={d} className={`ag-day${d === today ? ' today' : ''}${d === selected ? ' sel' : ''}`} onClick={() => setSelected(d)}>
              <span className="ag-n">{parseISO(d).getUTCDate()}</span>
              <span className="ag-dots">
                {meetsOn(d).length > 0 && <i className="ag-m" />}
                {tasksOn(d).some((t) => !t.done) && <i className="ag-t" />}
                {birthOn(d).length > 0 && <i className="ag-b" />}
              </span>
            </button>
          ) : <span key={`e${i}`} className="ag-day empty" />)}
        </div>
        <div className="ag-legend"><span><i className="ag-m" /> Reunião</span><span><i className="ag-t" /> Prazo de tarefa</span><span><i className="ag-b" /> Aniversário</span></div>
      </section>

      <section className="card secbox ag-list">
        <h3>{weekdayShort(selected)} {dm(selected)}</h3>
        {meetsOn(selected).length === 0 && tasksOn(selected).length === 0 && birthOn(selected).length === 0 && <div className="empty">Nada marcado neste dia.</div>}
        {birthOn(selected).map((b) => <div className="ag-item" key={`b${b.id}`}><Icon name="heart" /> <span>Aniversário de {b.name}</span></div>)}
        {meetsOn(selected).map((o) => (
          <div className="ag-item meet" key={`${o.meeting.id}${o.date}`}>
            <Icon name="users" />
            <span><strong>{o.meeting.title}</strong>{o.meeting.meet_time ? ` · ${o.meeting.meet_time}` : ''}{o.meeting.place ? ` · ${o.meeting.place}` : ''}
              <small>{o.meeting.participants.map(nameOf).filter(Boolean).join(', ')}</small></span>
          </div>
        ))}
        {tasksOn(selected).map((t) => (
          <div className={`ag-item${t.done ? ' done' : ''}`} key={t.id}>
            <Icon name="check" />
            <span>{t.title}<small>{nameOf(t.person_id)}{t.done ? ' · feita' : ''}</small></span>
          </div>
        ))}
      </section>

      <section className="card secbox ag-birth">
        <div className="ag-bh"><h3>Aniversários</h3>{manager && <button type="button" className="btn" onClick={() => setEditBirth(!editBirth)}>{editBirth ? 'Pronto' : 'Editar'}</button>}</div>
        {birthdays.length === 0 && <div className="empty">Nenhum aniversário cadastrado.</div>}
        {birthdays.map((b) => (
          <div className="ag-brow" key={b.id}>
            {editBirth ? (
              <>
                <input className="inp ag-bname" defaultValue={b.name} aria-label="Nome" onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== b.name) void guard(() => saveBirthday({ ...b, name: e.target.value })) }} />
                <span className="ag-bedit">
                  <select className="sel" value={b.birth_day} aria-label={`Dia do aniversário de ${b.name}`} onChange={(e) => void guard(() => saveBirthday({ ...b, birth_day: Number(e.target.value) }))}>
                    {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                  </select>
                  <select className="sel" value={b.birth_month} aria-label={`Mês do aniversário de ${b.name}`} onChange={(e) => void guard(() => saveBirthday({ ...b, birth_month: Number(e.target.value) }))}>
                    {MONTHS_FULL.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                  <button type="button" className="eq2-x" aria-label={`Tirar ${b.name}`} onClick={() => { if (window.confirm(`Tirar o aniversário de ${b.name}?`)) void guard(() => deleteBirthday(b.id)) }}><Icon name="x" /></button>
                </span>
              </>
            ) : <><span>{b.name}</span><span>{String(b.birth_day).padStart(2, '0')}/{String(b.birth_month).padStart(2, '0')}</span></>}
          </div>
        ))}
        {editBirth && (
          <div className="ag-brow ag-bnew">
            <input className="inp ag-bname" placeholder="Nome" value={newB.name} onChange={(e) => setNewB({ ...newB, name: e.target.value })} />
            <span className="ag-bedit">
              <select className="sel" value={newB.day} aria-label="Dia" onChange={(e) => setNewB({ ...newB, day: e.target.value })}>
                <option value="">Dia</option>{Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </select>
              <select className="sel" value={newB.month} aria-label="Mês" onChange={(e) => setNewB({ ...newB, month: e.target.value })}>
                <option value="">Mês</option>{MONTHS_FULL.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => { if (!newB.name.trim() || !newB.day || !newB.month) { if (notify) notify('Escreva o nome, o dia e o mês.'); return } void guard(async () => { await saveBirthday({ name: newB.name, birth_day: Number(newB.day), birth_month: Number(newB.month) }); setNewB({ name: '', day: '', month: '' }) }) }}>Adicionar</button>
            </span>
          </div>
        )}
        {missingLater.length > 0 && <small className="eq-hint">Falta o aniversário de {missingLater.join(' e de ')}.</small>}
      </section>
    </div>
  )

  async function guard(action: () => Promise<void>) {
    try {
      await action()
      setBirthdays(await loadBirthdays())
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível salvar.'
      if (notify) notify(msg); else setError(msg)
    }
  }
}
