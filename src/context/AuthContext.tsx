import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { PREVIEW, SUPABASE_KEY, SUPABASE_URL } from '@/lib/utils'
import { cpfDigits, cpfEmail } from '@/lib/cpf'

export type Access = {
  userId: string | null
  core: boolean
  pastor: boolean
  tarefasViewer: boolean
  personId: string | null
  name: string | null
  shortName: string | null
  coreName: string | null
}

type AuthValue = {
  ready: boolean
  email: string | null
  access: Access | null
  signIn: (login: string, password: string) => Promise<string | null>
  firstAccess: (cpf: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

const CORE_ACCESS: Access = { userId: null, core: true, pastor: false, tarefasViewer: false, personId: null, name: null, shortName: null, coreName: null }

async function loadAccess(): Promise<Access> {
  const { data, error } = await supabase.rpc('central_whoami')
  if (error || !data) return CORE_ACCESS
  const row = data as Record<string, unknown>
  return {
    userId: (row.user_id as string) || null,
    core: Boolean(row.core),
    pastor: Boolean(row.pastor),
    tarefasViewer: Boolean(row.tarefas_viewer),
    personId: (row.person_id as string) || null,
    name: (row.name as string) || null,
    shortName: (row.short_name as string) || null,
    coreName: (row.core_name as string) || null,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [access, setAccess] = useState<Access | null>(null)

  useEffect(() => {
    if (PREVIEW) {
      setAccess(CORE_ACCESS)
      setReady(true)
      return
    }
    let alive = true
    async function apply(nextEmail: string | null) {
      if (!nextEmail) {
        if (!alive) return
        setEmail(null)
        setAccess(null)
        setReady(true)
        return
      }
      const next = await loadAccess()
      if (!alive) return
      setAccess(next)
      setEmail(nextEmail)
      setReady(true)
    }
    supabase.auth.getSession().then(({ data }) => void apply(data.session?.user.email ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return
      window.setTimeout(() => void apply(session?.user.email ?? null), 0)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [])

  async function signIn(login: string, password: string): Promise<string | null> {
    const raw = login.trim()
    const isEmail = raw.includes('@')
    if (!isEmail && cpfDigits(raw).length !== 11) return 'Digite o CPF com 11 números.'
    if (PREVIEW) {
      setEmail(raw)
      return null
    }
    const target = isEmail ? raw : await cpfEmail(raw)
    const { error } = await supabase.auth.signInWithPassword({ email: target, password })
    if (!error) return null
    if (/invalid login/i.test(error.message)) {
      return isEmail ? 'E-mail ou senha não conferem.' : 'CPF ou senha não conferem. Se é a sua primeira vez, toque em "Primeiro acesso".'
    }
    if (/email not confirmed/i.test(error.message)) return 'Este e-mail ainda não foi confirmado no Supabase.'
    return error.message
  }

  async function firstAccess(cpf: string, password: string): Promise<string | null> {
    if (cpfDigits(cpf).length !== 11) return 'Digite o CPF com 11 números.'
    if (password.length < 6) return 'A senha precisa ter pelo menos 6 caracteres.'
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/central-primeiro-acesso`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
        body: JSON.stringify({ cpf: cpfDigits(cpf), password }),
      })
      const body = await response.json().catch(() => ({}))
      if (response.ok && body.ok) return signIn(cpf, password)
      if (body.error === 'nao_cadastrado') return 'Esse CPF não está cadastrado. Fale com a Isabelle ou o Hiago.'
      if (body.error === 'ja_ativo') return 'Esse CPF já tem senha. Entre normalmente. Se esqueceu, peça à Isabelle ou ao Hiago para zerar.'
      return 'Não deu para criar a senha agora. Tente de novo.'
    } catch {
      return 'Sem conexão. Tente de novo.'
    }
  }

  async function signOut() {
    if (!PREVIEW) await supabase.auth.signOut()
    setEmail(null)
    setAccess(null)
  }

  return <AuthContext.Provider value={{ ready, email, access, signIn, firstAccess, signOut }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('Auth ausente')
  return value
}
