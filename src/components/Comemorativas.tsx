import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '@/components/Icon'
import { useData } from '@/context/DataContext'
import { useUi } from '@/context/UiContext'
import { MONTHS_FULL, todayISO } from '@/lib/dates'
import { nextCommemorative } from '@/lib/logic'
import type { CommemorativeDate } from '@/lib/types'
import { uid } from '@/lib/utils'

type Draft = {
  id: string
  title: string
  day: string
  month: number
  repeat: boolean
  year: string
  note: string
  notice: string
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function emptyDraft(): Draft {
  return { id: uid(), title: '', day: '', month: 1, repeat: true, year: String(Number(todayISO().slice(0, 4)) + 1), note: '', notice: '7' }
}

function toDraft(row: CommemorativeDate): Draft {
  return {
    id: row.id,
    title: row.title,
    day: row.day ? String(row.day) : '',
    month: row.month,
    repeat: row.year === null,
    year: String(row.year ?? Number(todayISO().slice(0, 4)) + 1),
    note: row.note || '',
    notice: String(row.notice_days),
  }
}

export function Comemorativas() {
  const data = useData()
  const today = todayISO()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState<CommemorativeDate | null>(null)
  const rows = [...data.bundle.commemorative_dates].sort((a, b) => {
    const left = nextCommemorative(a, today)
    const right = nextCommemorative(b, today)
    if (left && right) return left.localeCompare(right)
    if (left) return -1
    if (right) return 1
    return a.month - b.month || a.title.localeCompare(b.title, 'pt')
  })

  return (
    <section className="card secbox commem" id="datas-comemorativas">
      <div className="bh">
        <h2><Icon name="flag" /> Datas comemorativas</h2>
        <button type="button" className="btn pri" onClick={() => { setEditing(false); setDraft(emptyDraft()) }}><Icon name="plus" /> Data</button>
      </div>
      <p className="src">Cada data cria duas tarefas: preparar a arte ou o vídeo alguns dias antes e postar no próprio dia.</p>
      {rows.length === 0 && <div className="empty">Nenhuma data cadastrada.</div>}
      <div className="commem-list">
        {rows.map((row) => (
          <div className="commem-row" key={row.id}>
            <div className="cd">
              <b>{row.day ? `${pad(row.day)}/${pad(row.month)}` : MONTHS_FULL[row.month - 1].slice(0, 3)}</b>
              <small>{row.year ?? 'todo ano'}</small>
            </div>
            <div className="tx">
              <h3>{row.title}</h3>
              <span className="src">
                {row.day ? `Avisar ${row.notice_days} ${row.notice_days === 1 ? 'dia' : 'dias'} antes` : 'Sem dia definido: escolha o dia para gerar as tarefas'}
                {row.note ? ` · ${row.note}` : ''}
              </span>
            </div>
            <div className="top-actions">
              <button type="button" className="btn" onClick={() => { setEditing(true); setDraft(toDraft(row)) }}>Editar</button>
              <button type="button" className="btn" onClick={() => setRemoving(row)}>Excluir</button>
            </div>
          </div>
        ))}
      </div>
      <CommemDialog draft={draft} editing={editing} onChange={setDraft} onClose={() => setDraft(null)} />
      <RemoveDialog row={removing} onClose={() => setRemoving(null)} />
    </section>
  )
}

function CommemDialog({ draft, editing, onChange, onClose }: { draft: Draft | null; editing: boolean; onChange: (draft: Draft) => void; onClose: () => void }) {
  const data = useData()
  const ui = useUi()
  const [error, setError] = useState('')
  useEffect(() => setError(''), [draft?.id])
  const kindOf = (id: string) => data.bundle.commemorative_dates.find((item) => item.id === id)?.kind || 'data'

  async function save() {
    if (!draft) return
    const day = draft.day.trim() === '' ? null : Number(draft.day)
    const notice = Number(draft.notice)
    const year = draft.repeat ? null : Number(draft.year)
    if (!draft.title.trim()) return setError('Escreva o nome da data.')
    if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) return setError('O dia precisa estar entre 1 e 31.')
    if (!Number.isInteger(notice) || notice < 0 || notice > 365) return setError('Avisar quantos dias antes: entre 0 e 365.')
    if (year !== null && (!Number.isInteger(year) || year < 2000 || year > 2100)) return setError('Escolha um ano válido.')
    setError('')
    try {
      await data.saveCommemorative({
        id: draft.id,
        title: draft.title.trim(),
        day,
        month: draft.month,
        year,
        note: draft.note.trim() || null,
        notice_days: notice,
        kind: kindOf(draft.id),
      })
      ui.toast(editing ? 'Data atualizada. As tarefas foram ajustadas.' : 'Data cadastrada. As tarefas já estão na semana certa.')
      onClose()
    } catch {
      setError('Não foi possível salvar. Tente de novo.')
    }
  }

  return (
    <Dialog open={draft !== null} onOpenChange={(value) => !value && onClose()}>
      <DialogContent>
        {draft && (
          <>
            <div className="mh5">
              <div>
                <div className="eb">Tarefas</div>
                <DialogTitle className="dlg-title">{editing ? 'Editar data comemorativa' : 'Nova data comemorativa'}</DialogTitle>
                <DialogDescription className="dlg-desc">A data cria "Preparar arte ou vídeo" (dias antes) e "Postar hoje" (no dia).</DialogDescription>
              </div>
              <button type="button" className="xb" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
            </div>
            <div className="mb stack">
              <label className="field">Título
                <input className="inp" aria-label="Título da data" value={draft.title} onChange={(event) => onChange({ ...draft, title: event.target.value })} placeholder="Dia dos Povos Indígenas" />
              </label>
              <div className="form-grid">
                <label className="field">Dia
                  <input className="inp" aria-label="Dia" type="number" min={1} max={31} value={draft.day} onChange={(event) => onChange({ ...draft, day: event.target.value })} placeholder="19" />
                </label>
                <label className="field">Mês
                  <select className="sel" aria-label="Mês da data" value={draft.month} onChange={(event) => onChange({ ...draft, month: Number(event.target.value) })}>
                    {MONTHS_FULL.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
                  </select>
                </label>
                <label className="field">Repetição
                  <select className="sel" aria-label="Repetição" value={draft.repeat ? 'todo' : 'ano'} onChange={(event) => onChange({ ...draft, repeat: event.target.value === 'todo' })}>
                    <option value="todo">Repetir todo ano</option>
                    <option value="ano">Só em um ano</option>
                  </select>
                </label>
                {!draft.repeat && (
                  <label className="field">Ano
                    <input className="inp" aria-label="Ano da data" type="number" min={2000} max={2100} value={draft.year} onChange={(event) => onChange({ ...draft, year: event.target.value })} />
                  </label>
                )}
                <label className="field">Avisar quantos dias antes
                  <input className="inp" aria-label="Avisar quantos dias antes" type="number" min={0} max={365} value={draft.notice} onChange={(event) => onChange({ ...draft, notice: event.target.value })} />
                </label>
              </div>
              <label className="field">Observação (opcional)
                <input className="inp" aria-label="Observação" value={draft.note} onChange={(event) => onChange({ ...draft, note: event.target.value })} />
              </label>
              {draft.day.trim() === '' && <p className="src">Sem o dia, a data fica guardada mas ainda não cria tarefas.</p>}
              {error && <p className="err">{error}</p>}
            </div>
            <div className="mf">
              <span />
              <div className="top-actions">
                <button type="button" className="btn" onClick={onClose}>Cancelar</button>
                <button type="button" className="btn pri" onClick={() => void save()}>Salvar</button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function RemoveDialog({ row, onClose }: { row: CommemorativeDate | null; onClose: () => void }) {
  const data = useData()
  const ui = useUi()
  return (
    <Dialog open={row !== null} onOpenChange={(value) => !value && onClose()}>
      <DialogContent>
        <div className="mh5">
          <div>
            <div className="eb">Datas comemorativas</div>
            <DialogTitle className="dlg-title">Excluir esta data?</DialogTitle>
            <DialogDescription className="dlg-desc">{row?.title}. As tarefas dela (preparar e postar) também saem da semana.</DialogDescription>
          </div>
          <button type="button" className="xb" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
        </div>
        <div className="mf">
          <span />
          <div className="top-actions">
            <button type="button" className="btn" onClick={onClose}>Cancelar</button>
            <button type="button" className="btn pri" onClick={() => void (async () => {
              if (!row) return
              await data.removeCommemorative(row.id)
              ui.toast('Data excluída.')
              onClose()
            })()}>Excluir</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
