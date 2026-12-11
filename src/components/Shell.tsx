import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { hardRefresh, onNewVersion } from '@/lib/pwa'
import { Logos } from './Logos'
import { Icon } from './Icon'
import { Editors } from './Editors'
import { useAuth } from '@/context/AuthContext'
import { useData } from '@/context/DataContext'
import { useUi } from '@/context/UiContext'
import { todayISO } from '@/lib/dates'
import { postAlert } from '@/lib/logic'
import { ACCOUNTS, type Filter } from '@/lib/types'
import { Tarefas } from '@/pages/Tarefas'
import { Semana } from '@/pages/Semana'
import { Ideias } from '@/pages/Ideias'
import { Analises } from '@/pages/Analises'
import { Seguidores } from '@/pages/Seguidores'
import { Mil } from '@/pages/Mil'
import { Agenda } from '@/pages/Agenda'
import { Equipe } from '@/pages/Equipe'
import type { TeamTask } from '@/lib/team'
import type { Task } from '@/lib/types'
import { uid } from '@/lib/utils'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'

const NAV = [
  {
    sec: 'Planejar',
    items: [
      { to: '/tarefas', label: 'Tarefas', icon: 'list' },
      { to: '/equipe', label: 'Equipe', icon: 'users' },
      { to: '/agenda', label: 'Agenda', icon: 'cal' },
      { to: '/semana', label: 'Semana', icon: 'calx' },
      { to: '/ideias', label: 'Fábrica de Conteúdo', icon: 'bulb' },
    ],
  },
  {
    sec: 'Acompanhar',
    items: [
      { to: '/analises', label: 'Análises', icon: 'chart' },
      { to: '/seguidores', label: 'Painel de seguidores', icon: 'users' },
      { to: '/mil', label: 'Rumo aos Mil', icon: 'target' },
    ],
  },
]

const NAV_TAREFAS = [
  {
    sec: 'Equipe',
    items: [
      { to: '/equipe', label: 'Equipe', icon: 'users' },
      { to: '/agenda', label: 'Agenda', icon: 'cal' },
      { to: '/tarefas', label: 'Tarefas', icon: 'list' },
    ],
  },
]

const TITLES: Record<string, string> = {
  '/': 'Tarefas',
  '/tarefas': 'Tarefas',
  '/equipe': 'Equipe',
  '/agenda': 'Agenda',
  '/semana': 'Semana',
  '/ideias': 'Fábrica de Conteúdo',
  '/analises': 'Análises',
  '/seguidores': 'Seguidores',
  '/mil': 'Rumo aos Mil',
}

export function Shell() {
  const { signOut, access } = useAuth()
  const data = useData()
  const ui = useUi()
  const location = useLocation()
  const navigate = useNavigate()
  const tarefasOnly = Boolean(access?.tarefasViewer && !access.core && !access.pastor)
  const [bell, setBell] = useState(false)
  const [fresh, setFresh] = useState(false)
  useEffect(() => {
    const stop = onNewVersion(setFresh)
    return () => { stop() }
  }, [])
  const title = TITLES[location.pathname] || 'Tarefas'
  const today = todayISO()
  const alerts = data.bundle.posts.filter((post) => postAlert(post, today))
  const readOnly = ui.readOnly

  // Pastor: vê tudo, mas nada que grava funciona (o banco também bloqueia).
  function guard(event: ReactMouseEvent | ReactPointerEvent) {
    if (!readOnly) return
    const el = (event.target as HTMLElement).closest('button, input, textarea, label, [contenteditable]') as HTMLElement | null
    if (!el || el.closest('[data-ro-ok], .person-switch, .acc, .equipe, .update-bar')) return
    const text = `${el.textContent || ''} ${el.getAttribute('aria-label') || ''}`
    const writes = el.matches('input, textarea, label, .bx, .grip, .hrt, .btn-rec, .btn.pri, .nx, .task-dots, .task-go, .task-title')
      || /salvar|aprovar|ajuste|descartar|gravad|novo|nova|apagar|marcar|adicionar|anexar|criar|lan[çc]ar|arquivar|concluir|desmarcar|enviar|mover|editar|trocar|capa|ligar|vincular|arrastar|feito|feita|pronto|postad/i.test(text)
    if (!writes) return
    event.preventDefault()
    event.stopPropagation()
    if (event.type === 'click') ui.toast('Só visualização: aqui você não muda nada.')
  }

  async function copyToTarefas(team: TeamTask, date: string): Promise<string> {
    const id = uid()
    const task: Task = {
      id, title: team.title, assignee: access?.coreName || ui.person, account: null, due_date: date, done: false,
      kind: 'adhoc', rolled_from: null, origin_date: date, post_id: null, idea_id: null, fixed_task_id: null,
      step: null, badge: 'eventual', note: team.description || null, sort: 60,
    }
    await data.saveTask(task)
    return id
  }

  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <Logos />
          <div>
            <div className="bt">Comunicando</div>
            <div className="bs">a Missão</div>
          </div>
        </div>
        {!readOnly && (
          <button type="button" className="newbtn" onClick={() => ui.openPost(null)}>
            <Icon name="plus" /> Novo conteúdo
          </button>
        )}
        <div className="nav">
          {(tarefasOnly ? NAV_TAREFAS : NAV).map((group) => (
            <div key={group.sec}>
              <div className="sec">{group.sec}</div>
              {group.items.map((item) => (
                <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive ? 'on' : '')}>
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </div>
        <div className="foot">
          <div className="team">
            <span className="tl">Equipe</span>
            <span className="av" style={{ background: '#5B6CF0' }}>E</span>
            <span className="av" style={{ background: '#0EA5A4' }}>R</span>
            <span className="av" style={{ background: '#E0518A' }}>B</span>
            <span className="av" style={{ background: '#F16623' }}>L</span>
          </div>
          <AccountSwitch filter={ui.filter} onChange={ui.setFilter} />
          <button type="button" className="logout" onClick={() => void hardRefresh()}>Atualizar app</button>
          <button type="button" className="logout" onClick={() => void signOut()}>Sair</button>
        </div>
      </aside>
      <div className="mobile-top topg only-mobile">
        <div className="hd">
          <div className="l">
            <Logos />
            <div>
              <div className="eb">Comunicando a Missão</div>
              <h1>{title}</h1>
            </div>
          </div>
          <button type="button" className="bell" onClick={() => setBell((value) => !value)} aria-label="Alertas">
            <Icon name="bell" />
          </button>
        </div>
      </div>
      {bell && (
        <div className="bell-panel only-mobile">
          {alerts.length === 0 && <p>Nenhum alerta de capa ou legenda.</p>}
          {alerts.map((post) => (
            <button type="button" key={post.id} onClick={() => { ui.openPost(post); setBell(false) }}>
              {post.title}
              <small>{postAlert(post, today)?.line}</small>
            </button>
          ))}
        </div>
      )}
      <main className={`main${readOnly ? ' ro' : ''}`} onClickCapture={guard} onPointerDownCapture={guard}>
        {fresh && (
          <div className="update-bar" role="status">
            <span>Nova versão da Central.</span>
            <button type="button" className="nx" onClick={() => void hardRefresh()}>Atualizar agora</button>
          </div>
        )}
        {readOnly && location.pathname !== '/equipe' && <div className="ro-bar">Só visualização: você vê tudo, mas não muda nada aqui. Suas tarefas ficam na aba Equipe.</div>}
        {(location.pathname === '/tarefas' || (location.pathname === '/equipe' && !readOnly && !access?.coreName)) && <PersonSwitch />}
        {data.loading && <p className="src">Carregando a central…</p>}
        {data.error && <p className="err">{data.error}</p>}
        {!data.loading && (
          <Routes>
            <Route path="/" element={<Navigate to={readOnly ? '/equipe' : '/tarefas'} replace />} />
            <Route path="/hoje" element={<Navigate to="/tarefas" replace />} />
            <Route path="/tarefas" element={<Tarefas />} />
            <Route path="/equipe" element={access ? <Equipe access={access} corePerson={ui.person} onCopy={readOnly ? undefined : copyToTarefas} notify={ui.toast} canOpenTarefas={Boolean(access.core || access.pastor || access.tarefasViewer)} onOpenTarefas={(who) => { ui.setPerson(who); navigate('/tarefas') }} /> : null} />
            <Route path="/agenda" element={access ? <Agenda access={access} corePerson={ui.person} notify={ui.toast} /> : null} />
            <Route path="/semana" element={tarefasOnly ? <Navigate to="/equipe" replace /> : <Semana />} />
            <Route path="/ano" element={<Navigate to="/tarefas" replace />} />
            <Route path="/ideias" element={tarefasOnly ? <Navigate to="/equipe" replace /> : <Ideias />} />
            <Route path="/narrativa" element={<Navigate to="/tarefas" replace />} />
            <Route path="/biblioteca" element={<Navigate to="/tarefas" replace />} />
            <Route path="/reels" element={<Navigate to="/tarefas" replace />} />
            <Route path="/carrosseis" element={<Navigate to="/tarefas" replace />} />
            <Route path="/stories" element={<Navigate to="/tarefas" replace />} />
            <Route path="/analises" element={tarefasOnly ? <Navigate to="/equipe" replace /> : <Analises />} />
            <Route path="/seguidores" element={tarefasOnly ? <Navigate to="/equipe" replace /> : <Seguidores />} />
            <Route path="/mil" element={tarefasOnly ? <Navigate to="/equipe" replace /> : <Mil />} />
          </Routes>
        )}
      </main>
      <nav className="mobile-tab only-mobile">
        <NavLink to="/tarefas" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="list" /><span>Tarefas</span></NavLink>
        {readOnly
          ? <NavLink to="/equipe" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="users" /><span>Equipe</span></NavLink>
          : <button type="button" className="fab" onClick={() => ui.openPost(null)} aria-label="Novo conteúdo"><Icon name="plus" /></button>}
        {tarefasOnly
          ? <NavLink to="/agenda" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="cal" /><span>Agenda</span></NavLink>
          : <NavLink to="/semana" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="calx" /><span>Semana</span></NavLink>}
        <button type="button" className={ui.more ? 'on' : ''} onClick={() => ui.setMore(true)}><Icon name="menu" /><span>Mais</span></button>
      </nav>
      {ui.more && (
        <div className="more-sheet only-mobile">
          <div className="more-card">
            <div className="bh"><h2>Mais</h2><button type="button" className="xb" onClick={() => ui.setMore(false)}><Icon name="x" /></button></div>
            {(tarefasOnly ? NAV_TAREFAS : NAV).flatMap((group) => group.items).map((item) => (
              <NavLink key={item.to} to={item.to} onClick={() => ui.setMore(false)}>
                <Icon name={item.icon} /> {item.label}
              </NavLink>
            ))}
            <AccountSwitch filter={ui.filter} onChange={ui.setFilter} />
            <button type="button" className="logout" onClick={() => void hardRefresh()}>Atualizar app</button>
            <button type="button" className="logout" onClick={() => void signOut()}>Sair</button>
          </div>
        </div>
      )}
      <Editors />
      {ui.notice && <div className="toast">{ui.notice}</div>}
    </div>
  )
}

export function AccountSwitch({ filter, onChange }: { filter: Filter; onChange: (filter: Filter) => void }) {
  return (
    <div className="acc">
      <div className="lbl">Conta</div>
      <div className="seg">
        <button type="button" className={filter === 'todas' ? 'on' : ''} onClick={() => onChange('todas')}>
          <i className="dot" style={{ background: 'linear-gradient(90deg,#F16623 50%,#C9A227 50%)' }} />
          <span className="lab">Todas</span>
          <i className="radio" />
        </button>
        {ACCOUNTS.map((item) => (
          <button type="button" key={item.id} className={filter === item.id ? 'on' : ''} onClick={() => onChange(item.id)}>
            <i className={`dot ${item.id === 'escola' ? 'd-mj' : 'd-mi'}`} />
            <span className="lab">{item.name}<small>{item.handle}</small></span>
            <i className="radio" />
          </button>
        ))}
      </div>
    </div>
  )
}

export function PersonSwitch() {
  const ui = useUi()
  return (
    <div className="person-switch" role="group" aria-label="Ver tarefas de">
      {(['Isabelle', 'Richard'] as const).map((name) => (
        <button type="button" key={name} className={ui.person === name ? 'on' : ''} onClick={() => ui.setPerson(name)}>{name}</button>
      ))}
    </div>
  )
}
