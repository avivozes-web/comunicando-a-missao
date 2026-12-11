import { createClient } from 'npm:@supabase/supabase-js@2'

// Primeiro acesso: a pessoa com CPF cadastrado (só o hash, em team_logins) cria a própria senha.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function j(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return j({ error: 'metodo' }, 405)
  try {
    const body = await req.json().catch(() => ({}))
    const digits = String(body.cpf || '').replace(/\D/g, '')
    const password = typeof body.password === 'string' ? body.password : ''
    if (digits.length !== 11) return j({ error: 'cpf_invalido' }, 400)
    if (password.length < 6) return j({ error: 'senha_curta' }, 400)
    const hash = await sha256('mjcentral:' + digits)
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: login, error: e0 } = await admin.from('team_logins').select('person_id').eq('cpf_hash', hash).maybeSingle()
    if (e0) return j({ error: 'falhou', detail: e0.message }, 500)
    if (!login) return j({ error: 'nao_cadastrado' }, 404)
    const { data: person, error: e1 } = await admin.from('team_people').select('id,user_id,active').eq('id', login.person_id).single()
    if (e1 || !person || !person.active) return j({ error: 'nao_cadastrado' }, 404)
    if (person.user_id) return j({ error: 'ja_ativo' }, 409)
    const email = `c${hash.slice(0, 32)}@central.missaojosue.com.br`
    const { data: created, error: e2 } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { person_id: person.id } })
    if (e2 || !created?.user) {
      if (/already|registered|exists/i.test(e2?.message || '')) return j({ error: 'ja_ativo' }, 409)
      return j({ error: 'falhou', detail: e2?.message }, 500)
    }
    const { data: upd, error: e3 } = await admin.from('team_people').update({ user_id: created.user.id }).eq('id', person.id).is('user_id', null).select('id')
    if (e3 || !upd?.length) {
      await admin.auth.admin.deleteUser(created.user.id)
      return j({ error: 'ja_ativo' }, 409)
    }
    return j({ ok: true })
  } catch (err) {
    return j({ error: 'falhou', detail: String(err) }, 500)
  }
})
