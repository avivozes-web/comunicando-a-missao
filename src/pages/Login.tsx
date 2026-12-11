import { useState, type FormEvent } from 'react'
import { Logos } from '@/components/Logos'
import { Icon } from '@/components/Icon'
import { useAuth } from '@/context/AuthContext'
import { formatCpf } from '@/lib/cpf'

export function Login() {
  const { signIn, firstAccess } = useAuth()
  const [mode, setMode] = useState<'login' | 'first'>('login')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const first = mode === 'first'

  function onLogin(value: string) {
    setLogin(value.includes('@') || /[a-z]/i.test(value) ? value : formatCpf(value))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!login.trim() || !password) {
      setError(first ? 'Preencha o CPF e a nova senha.' : 'Preencha o CPF e a senha.')
      return
    }
    if (first && password !== confirm) {
      setError('As duas senhas não são iguais.')
      return
    }
    setBusy(true)
    setError('')
    const message = first ? await firstAccess(login, password) : await signIn(login, password)
    setBusy(false)
    if (message) setError(message)
  }

  return (
    <div className="login-screen">
      <div className="login-bg" />
      <div className="orb a" />
      <div className="orb b" />
      <div className="orb c" />
      <form className="login-stage" onSubmit={(event) => void submit(event)}>
        <div className="brandline">
          <Logos />
          <h1>Comunicando a Missão</h1>
          <div className="sub">A central da mídia da Escola e da Missão. Agenda, tarefas, ideias e análises, num lugar só.</div>
          <div className="icos">
            <span className="ico-c navy"><Icon name="book" /></span>
            <span className="ico-c navy"><Icon name="cap" /></span>
            <span className="ico-c navy"><Icon name="globe" /></span>
            <span className="ico-c navy"><Icon name="compass" /></span>
          </div>
        </div>
        <div className="box">
          <h2>{first ? 'Primeiro acesso' : 'Entrar'}</h2>
          <div className="sub">{first ? 'Digite o seu CPF e crie a sua senha.' : 'Entre com o seu CPF e a sua senha.'}</div>
          <label className="lab" htmlFor="login">{first ? 'CPF' : 'CPF ou e-mail da equipe'}</label>
          <input id="login" className="inp" type="text" inputMode={first ? 'numeric' : 'text'} autoComplete="username" placeholder="000.000.000-00" value={login} onChange={(event) => onLogin(event.target.value)} />
          <label className="lab" htmlFor="senha">{first ? 'Nova senha (mínimo 6 caracteres)' : 'Senha'}</label>
          <input id="senha" className="inp" type="password" autoComplete={first ? 'new-password' : 'current-password'} placeholder="••••••••" value={password} onChange={(event) => setPassword(event.target.value)} />
          {first && (
            <>
              <label className="lab" htmlFor="senha2">Repita a senha</label>
              <input id="senha2" className="inp" type="password" autoComplete="new-password" placeholder="••••••••" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </>
          )}
          {error && <div className="err">{error}</div>}
          <button className="login-go" type="submit" disabled={busy}>
            <Icon name="lock" /> {busy ? 'Aguarde…' : first ? 'Criar senha e entrar' : 'Entrar'}
          </button>
          <button type="button" className="login-alt" onClick={() => { setMode(first ? 'login' : 'first'); setError('') }}>
            {first ? 'Já tenho senha' : 'Primeiro acesso? Crie a sua senha'}
          </button>
          <div className="note"><Icon name="lock" /> Esqueceu a senha? Peça à Isabelle ou ao Hiago.</div>
        </div>
        <div className="login-foot">@missaojosue.educacao · @missaojosue.ofc</div>
      </form>
    </div>
  )
}
