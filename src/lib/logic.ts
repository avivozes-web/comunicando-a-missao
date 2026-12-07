import { addDays, asDate, daysBetween, dm, isoWeekday, weekdayShort } from './dates.ts'
import { DEFAULT_ASSIGNEES, type Account, type Assignees, type CheckItem, type CommemorativeDate, type Filter, type Idea, type IdeaStatus, type Post, type PostStatus, type Task, type TaskStep } from './types.ts'

const RANK: PostStatus[] = ['ideia', 'roteiro', 'gravado', 'editado', 'arte_pronta', 'aprovado', 'pronto', 'postado']

const STEP_PREFIX: Record<TaskStep, string> = {
  gravar: 'Gravar ',
  editar: 'Editar ',
  aprovar: 'Aprovar a capa e a legenda do ',
  postar: 'Postar: ',
}

export function isVideoFormat(format: string): boolean {
  return format === 'reel' || format === 'video'
}

// Carrossel, post leve e stories não são gravados nem editados.
export function postarPrefix(format: string): string {
  if (format === 'reel' || format === 'video') return 'Postar o vídeo: '
  if (format === 'carrossel') return 'Postar o carrossel: '
  if (format === 'stories') return 'Postar o stories: '
  if (format === 'post_leve') return 'Postar o post leve: '
  return 'Postar: '
}

export function stepPrefix(step: TaskStep, format: string): string {
  if (step === 'postar') return postarPrefix(format)
  if (!isVideoFormat(format) && step === 'gravar') return 'Plano slide por slide do '
  if (!isVideoFormat(format) && step === 'editar') return 'Confecção do '
  return STEP_PREFIX[step]
}

export function stepLabel(step: TaskStep, format: string): string {
  if (!isVideoFormat(format) && step === 'gravar') return 'Plano slide por slide'
  if (!isVideoFormat(format) && step === 'editar') return 'Confecção'
  return { gravar: 'Gravar', editar: 'Editar', aprovar: 'Aprovar', postar: 'Postar' }[step]
}

export function defaultAssignees(format: string): Assignees {
  if (isVideoFormat(format)) return { ...DEFAULT_ASSIGNEES }
  return { ...DEFAULT_ASSIGNEES, gravar: 'Isabelle', editar: 'Lídia + Isabelle' }
}

export function reaches(status: PostStatus, need: PostStatus): boolean {
  return RANK.indexOf(status) >= RANK.indexOf(need)
}

export function isPlaceholder(title: string): boolean {
  return /a definir|tema a definir|nenhum marcado|sem tema/i.test(title)
}

export function showTask(task: Task): boolean {
  return Boolean(task.id)
}

export function postsOnDay(posts: Post[], date: string, account?: Account | null): Post[] {
  const day = asDate(date)
  return posts.filter((post) => asDate(post.scheduled_date) === day && (account == null || post.account === account))
}

export function matchesAccount(account: Account | null | undefined, filter: Filter): boolean {
  if (filter === 'todas' || !account) return true
  return account === filter
}

export function timeLabel(value: string | null): string | null {
  if (!value) return null
  const [h, m] = value.slice(0, 5).split(':')
  return `${h}h${m}`
}

export type AlertInfo = { when: string; miss: string; line: string }

export function postAlert(post: Post, today: string): AlertInfo | null {
  if (post.status === 'postado') return null
  const days = daysBetween(today, post.scheduled_date)
  if (days < 0 || days > 7) return null
  const needsCover = post.format === 'reel' || post.format === 'video'
  const noCover = needsCover && !post.cover_url && !post.cover_thumb_url
  const noLeg = !post.legenda?.trim()
  if (!noCover && !noLeg) return null
  const when = days === 0 ? 'É hoje' : days === 1 ? 'Falta 1 dia' : `Faltam ${days} dias`
  const miss = noCover && noLeg ? 'sem capa/legenda' : noCover ? 'sem capa' : 'sem legenda'
  return { when, miss, line: `${when} · ${miss}` }
}

function lower(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] || ''
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

export function resumoDoDia(tasks: Task[], posts: Post[], today: string): string {
  const open = tasks.filter((task) => task.due_date === today && !task.done && showTask(task))
  const pending = posts.filter(
    (post) => post.scheduled_date === today && post.status !== 'postado' && !isPlaceholder(post.title),
  )
  if (open.length === 0 && pending.length === 0) {
    const any = tasks.some((task) => task.due_date === today) || posts.some((post) => post.scheduled_date === today)
    return any ? 'Hoje: a rotina de hoje está em dia.' : 'Hoje: nada programado.'
  }
  const gravar = open.filter((task) => /^gravar\b/i.test(task.title))
  const aprovar = open.filter((task) => /^aprovar\b/i.test(task.title))
  const rest = open.filter((task) => !gravar.includes(task) && !aprovar.includes(task))
  const bits: string[] = []
  if (gravar.length === 1) bits.push(lower(gravar[0].title))
  else if (gravar.length > 1) bits.push(`gravar ${gravar.length} vídeos`)
  if (aprovar.length === 1) bits.push(lower(aprovar[0].title))
  else if (aprovar.length > 1) bits.push(`aprovar ${aprovar.length} legendas`)
  for (const task of rest) bits.push(lower(task.title))
  for (const post of pending) bits.push(`publicar ${post.title}`)
  return `Hoje: ${joinPt(bits)}.`
}

// Data calculada pelo sistema não cai em sábado nem domingo: vai para a sexta antes.
export function workdayBefore(date: string): string {
  const weekday = isoWeekday(date)
  if (weekday === 6) return addDays(date, -1)
  if (weekday === 7) return addDays(date, -2)
  return date
}

// Quem faz: a visão Richard mostra só as tarefas com o nome dele.
export type Person = 'Isabelle' | 'Richard'

export function taskForPerson(task: Task, person: Person): boolean {
  if (person === 'Isabelle') return true
  return /richard/i.test(task.assignee || '')
}

export function autoTaskTitle(task: Task, format: string, title: string): boolean {
  const prefixes = [
    stepPrefix(task.step || 'postar', format),
    'Postar ',
    'Postar: ',
    'Gravar ',
    'Editar ',
    'Plano slide por slide do ',
    'Confecção do ',
    'Aprovar a capa e a legenda do ',
  ]
  return Boolean(task.step) && prefixes.some((prefix) => task.title === prefix + title)
}

// Conteúdo novo gera só a tarefa de postar. Gravar e editar entram pelas datas da Fábrica.
export function syncGeneratedTasks(tasks: Task[], post: Post, assignees: Assignees = DEFAULT_ASSIGNEES): Task[] {
  const others = tasks.filter((task) => task.post_id !== post.id)
  if (isPlaceholder(post.title)) return tasks
  const existing = tasks.filter((task) => task.post_id === post.id)
  const next = existing.map((task) => {
    if (!task.step) return task
    const title = autoTaskTitle(task, post.format, post.title)
      ? stepPrefix(task.step, post.format) + post.title
      : task.title
    if (task.step === 'postar') {
      const moved = task.due_date !== post.scheduled_date
      return {
        ...task,
        title,
        account: post.account,
        due_date: post.scheduled_date,
        origin_date: moved ? post.scheduled_date : task.origin_date,
        rolled_from: moved ? null : task.rolled_from,
        done: reaches(post.status, 'postado'),
      }
    }
    return { ...task, title, account: post.account }
  })
  if (!existing.some((task) => task.step === 'postar')) {
    next.push({
      id: crypto.randomUUID(),
      title: stepPrefix('postar', post.format) + post.title,
      assignee: assignees.postar || DEFAULT_ASSIGNEES.postar,
      account: post.account,
      due_date: post.scheduled_date,
      done: reaches(post.status, 'postado'),
      kind: 'generated',
      rolled_from: null,
      origin_date: post.scheduled_date,
      post_id: post.id,
      idea_id: null,
      fixed_task_id: null,
      step: 'postar',
      badge: null,
      note: null,
      sort: 83,
    })
  }
  return [...others, ...next]
}

export function mapIdeaStatus(status: IdeaStatus): PostStatus {
  if (status === 'postado') return 'postado'
  if (status === 'pronto_postar') return 'pronto'
  if (status === 'em_producao') return 'gravado'
  if (status === 'roteiro_pronto' || status === 'aprovada') return 'roteiro'
  return 'ideia'
}

export function ideaIsLinked(idea: Idea, tasks: Task[]): boolean {
  return tasks.some((task) => task.idea_id === idea.id || (idea.post_id !== null && task.post_id === idea.post_id))
}

export function linkedIdea(task: Task, ideas: Idea[]): Idea | undefined {
  if (task.idea_id) return ideas.find((idea) => idea.id === task.idea_id)
  if (task.post_id) return ideas.find((idea) => idea.post_id === task.post_id)
  return undefined
}

// Gravar e editar não geram mais tarefa sozinhos: quem cria é a Isabelle.
// As tarefas que já existem só acompanham o cartão; nenhuma nova nasce aqui.
export function syncIdeaDateTasks(tasks: Task[], idea: Idea): Task[] {
  if (idea.archived) return tasks
  let next = tasks
  const steps: { step: TaskStep; due: string | null }[] = [
    { step: 'gravar', due: idea.record_date },
    { step: 'editar', due: idea.edit_date },
  ]
  for (const { step, due } of steps) {
    if (!due) continue
    next = next.map((task) =>
      task.step === step && (task.idea_id === idea.id || (idea.post_id !== null && task.post_id === idea.post_id))
        ? { ...task, title: stepPrefix(step, idea.format) + idea.title, account: idea.account, due_date: due, origin_date: due, idea_id: idea.id, rolled_from: null }
        : task,
    )
  }
  if (idea.post_id) {
    next = next.map((task) => (task.post_id === idea.post_id && !task.idea_id ? { ...task, idea_id: idea.id } : task))
  }
  return next
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

// Dia da data no ano y (29/02 em ano comum vira o último dia de fevereiro). Sem dia: nada.
export function commemorativeOccurrence(date: CommemorativeDate, year: number): string | null {
  if (!date.day) return null
  const last = new Date(Date.UTC(year, date.month, 0)).getUTCDate()
  return `${year}-${pad2(date.month)}-${pad2(Math.min(date.day, last))}`
}

// Próxima vez em que a data cai (ou a de um ano fixo). Serve para ordenar a lista.
export function nextCommemorative(date: CommemorativeDate, today: string): string | null {
  const start = Number(today.slice(0, 4))
  const years = date.year ? [date.year] : [start, start + 1]
  for (const year of years) {
    const occ = commemorativeOccurrence(date, year)
    if (occ && occ >= today) return occ
  }
  return null
}

// Mesmas regras do banco: "Preparar arte ou vídeo" (dias de aviso antes) e "Postar hoje" (no dia).
export function commemorativeTasks(dates: CommemorativeDate[], from: string, to: string, today: string): Task[] {
  const rows: Task[] = []
  const startYear = Number(from.slice(0, 4)) - 1
  const endYear = Number(to.slice(0, 4)) + 1
  for (const date of dates) {
    for (let year = startYear; year <= endYear; year += 1) {
      if (date.year && date.year !== year) continue
      const occ = commemorativeOccurrence(date, year)
      if (!occ || occ < today) continue
      const prep = addDays(occ, -date.notice_days)
      const eff = prep > today ? prep : today
      const base = {
        assignee: 'Lídia', account: null, done: false, kind: 'generated' as const, rolled_from: null, post_id: null, idea_id: null,
        fixed_task_id: null, step: null, badge: null, note: date.note, commemorative_id: date.id,
      }
      if (occ >= from && occ <= to) {
        rows.push({ ...base, id: `commem-${date.id}-postar-${occ}`, title: `Postar hoje: ${date.title}`, due_date: occ, origin_date: occ, sort: 84, commemorative_step: 'postar' })
      }
      if (eff >= from && eff <= to) {
        rows.push({
          ...base, id: `commem-${date.id}-preparar-${prep}`, assignee: 'Lídia + Isabelle',
          title: `Preparar arte ou vídeo: ${date.title} (${pad2(Number(occ.slice(8, 10)))}/${occ.slice(5, 7)})`,
          due_date: eff, origin_date: prep, sort: 56, commemorative_step: 'preparar',
        })
      }
    }
  }
  return rows
}

export function aspectForFormat(format: string): string {
  if (format === 'reel' || format === 'stories') return '9:16'
  if (format === 'video') return '16:9'
  return '4:5'
}

export function programadoLabel(format: string, scheduledTime?: string | null): string {
  if (scheduledTime) return `Programado ${timeLabel(scheduledTime)}`
  if (format === 'carrossel' || format === 'post_leve') return 'Programado 12h07'
  if (format === 'reel' || format === 'video') return 'Programado 12h05'
  return 'Programado'
}

export function defaultChecklist(format: string, scheduledTime?: string | null): CheckItem[] {
  const programado = { label: programadoLabel(format, scheduledTime), done: false }
  if (format === 'reel' || format === 'video') {
    return [
      { label: 'Vídeo aprovado', done: false },
      { label: 'Capa', done: false },
      { label: 'Legenda do Instagram aprovada', done: false },
      { label: 'Legenda do WhatsApp', done: false },
      programado,
      { label: '1º comentário QUERO', done: false },
    ]
  }
  if (format === 'stories') {
    return [
      { label: 'Arte aprovada', done: false },
      { label: 'Legenda do WhatsApp', done: false },
      programado,
    ]
  }
  return [
    { label: 'Arte aprovada', done: false },
    { label: 'Legenda do Instagram aprovada', done: false },
    { label: 'Legenda do WhatsApp', done: false },
    programado,
    { label: '1º comentário QUERO', done: false },
  ]
}

export function blankChecklist(): CheckItem[] {
  return defaultChecklist('reel')
}

export function needsCoverUpload(format: string): boolean {
  return format === 'reel' || format === 'video'
}

export type Pendencia = {
  date: string
  title: string
  accounts: Account[]
  alert: string | null
  postId: string | null
}

const FORMAT_NAME: Record<string, string> = {
  reel: 'vídeo',
  video: 'vídeo',
  carrossel: 'carrossel',
  stories: 'stories',
  post_leve: 'post leve',
}

export function pendencias(posts: Post[], today: string): Pendencia[] {
  const start = addDays(startMonday(today), 7)
  const end = addDays(start, 4)
  const rows = posts
    .filter((post) => post.scheduled_date >= start && post.scheduled_date <= end && post.status !== 'postado')
    .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || a.account.localeCompare(b.account))
  const byDate = new Map<string, Post[]>()
  for (const post of rows) {
    const list = byDate.get(post.scheduled_date) || []
    list.push(post)
    byDate.set(post.scheduled_date, list)
  }
  const out: Pendencia[] = []
  for (const [date, group] of byDate) {
    const vague = group.filter((post) => isPlaceholder(post.title))
    const real = group.filter((post) => !isPlaceholder(post.title))
    if (vague.length > 1 && real.length === 0) {
      const bits = vague.map((post) => `${FORMAT_NAME[post.format] || post.format} da ${post.account === 'escola' ? 'Escola' : 'Missão'}`)
      out.push({
        date,
        title: `Definir o ${joinPt(bits)}`,
        accounts: vague.map((post) => post.account),
        alert: null,
        postId: vague[0].id,
      })
    } else {
      for (const post of vague) {
        const name = FORMAT_NAME[post.format] || post.format
        out.push({
          date,
          title: post.format === 'post_leve' ? 'Escolher o tema do post leve' : `Definir o ${name}`,
          accounts: [post.account],
          alert: null,
          postId: post.id,
        })
      }
    }
    for (const post of real) {
      const alert = postAlert(post, today)
      out.push({
        date,
        title: alert ? `Aprovar a capa e a legenda do ${post.title}` : post.title,
        accounts: [post.account],
        alert: alert?.line || null,
        postId: post.id,
      })
    }
  }
  return out
}

function startMonday(today: string): string {
  return addDays(today, 1 - isoWeekday(today))
}

export function taskBadge(task: Task, posts: Post[]): string | null {
  if (task.badge === 'eventual') return null
  if (task.step !== 'aprovar' || !task.post_id) return null
  const post = posts.find((item) => item.id === task.post_id)
  if (!post || post.scheduled_date === task.due_date) return null
  return dm(post.scheduled_date)
}

export function weekdayName(iso: string): string {
  return weekdayShort(iso)
}
