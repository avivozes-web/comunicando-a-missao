import { useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Icon } from './Icon'
import { Agenda } from '@/pages/Agenda'
import { Logos } from './Logos'
import { useAuth } from '@/context/AuthContext'
import { hardRefresh } from '@/lib/pwa'
import { Equipe } from '@/pages/Equipe'

// Tela leve de quem não é da mídia: só a aba Equipe.
export function MemberShell() {
  const { access, signOut } = useAuth()
  const [notice, setNotice] = useState<string | null>(null)
  function toast(message: string) {
    setNotice(message)
    window.setTimeout(() => setNotice((current) => (current === message ? null : current)), 3200)
  }
  if (!access) return null
  return (
    <div className="member-app">
      <header className="member-top">
        <div className="l">
          <Logos />
          <div>
            <div className="eb">Comunicando a Missão</div>
            <div className="mt">Equipe</div>
          </div>
        </div>
        <div className="r">
          <button type="button" className="logout" onClick={() => void hardRefresh()}>Atualizar</button>
          <button type="button" className="logout" onClick={() => void signOut()}>Sair</button>
        </div>
      </header>
      <main className="member-main">
        {access.personId
          ? (
            <Routes>
              <Route path="/agenda" element={<Agenda access={access} notify={toast} />} />
              <Route path="/equipe" element={<Equipe access={access} notify={toast} />} />
              <Route path="*" element={<Navigate to="/equipe" replace />} />
            </Routes>
          )
          : <p className="err">Seu login ainda não está ligado a ninguém da equipe. Fale com a Isabelle ou o Hiago.</p>}
      </main>
      {access.personId && (
        <nav className="member-tabs" aria-label="Equipe e Agenda">
          <NavLink to="/equipe" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="users" /><span>Equipe</span></NavLink>
          <NavLink to="/agenda" className={({ isActive }) => (isActive ? 'on' : '')}><Icon name="cal" /><span>Agenda</span></NavLink>
        </nav>
      )}
      {notice && <div className="toast">{notice}</div>}
    </div>
  )
}
