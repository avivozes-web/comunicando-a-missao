import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as api from '@/lib/api'
import { addDays, isoWeekday, todayISO } from '@/lib/dates'
import { aspectForFormat, commemorativeTasks, defaultChecklist, mapIdeaStatus, syncGeneratedTasks, syncIdeaDateTasks } from '@/lib/logic'
import type { Assignees, Bundle, CommemorativeDate, GoalConfig, Idea, Post, PostComment, PostFormat, Task, YearDate, YearMonth } from '@/lib/types'
import { PREVIEW, uid } from '@/lib/utils'

type DataValue = {
  loading: boolean
  error: string | null
  bundle: Bundle
  savePost: (post: Post, assignees?: Assignees) => Promise<void>
  removePost: (id: string) => Promise<void>
  setCover: (postId: string, file: File) => Promise<string>
  toggleCheck: (postId: string, index: number) => Promise<void>
  saveIdea: (idea: Idea) => Promise<void>
  launchIdea: (idea: Idea, date: string) => Promise<void>
  linkTaskToIdea: (taskId: string, ideaId: string) => Promise<void>
  removeIdea: (id: string) => Promise<void>
  setIdeaStatus: (id: string, status: Idea['status']) => Promise<void>
  toggleHeart: (id: string) => Promise<void>
  archiveIdea: (id: string, archived?: boolean) => Promise<void>
  saveTask: (task: Task) => Promise<void>
  saveComment: (comment: PostComment) => Promise<void>
  linkReportAction: (id: string, taskId: string) => Promise<void>
  saveTasks: (tasks: Task[]) => Promise<void>
  toggleTask: (id: string) => Promise<void>
  removeTask: (id: string) => Promise<void>
  stopFixedTask: (fixedId: string, from: string) => Promise<void>
  saveMonth: (row: YearMonth) => Promise<void>
  saveYearDate: (row: YearDate) => Promise<void>
  removeYearDate: (id: string) => Promise<void>
  saveCommemorative: (row: CommemorativeDate) => Promise<void>
  removeCommemorative: (id: string) => Promise<void>
  ensureWeekTasks: (from: string, to: string) => Promise<void>
  saveNarrative: (body: string) => Promise<void>
  saveTraga: (text: string) => Promise<void>
  reload: () => Promise<void>
}

const DataContext = createContext<DataValue | null>(null)

function maintain(bundle: Bundle, today: string) {
  for (const task of bundle.tasks) {
    if (!task.done && task.due_date < today && (task.kind === 'adhoc' || task.kind === 'generated')) {
      task.rolled_from = task.rolled_from || task.due_date
      task.due_date = today
    }
  }
  const end = addDays(today, 21)
  for (let day = today; day <= end; day = addDays(day, 1)) {
    const weekday = isoWeekday(day)
    for (const fixed of bundle.fixed_tasks) {
      if (!fixed.active || !fixed.weekdays.includes(weekday)) continue
      if (bundle.tasks.some((task) => task.fixed_task_id === fixed.id && task.origin_date === day)) continue
      bundle.tasks.push({
        id: uid(),
        title: fixed.title,
        assignee: fixed.assignee,
        account: fixed.account,
        due_date: day,
        done: false,
        kind: 'fixed',
        rolled_from: null,
        origin_date: day,
        post_id: null,
        idea_id: null,
        fixed_task_id: fixed.id,
        step: null,
        badge: null,
        note: null,
        sort: fixed.sort,
      })
    }
  }
}

async function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'))
    reader.readAsDataURL(file)
  })
}

export function DataProvider({ children, readOnly = false }: { children: ReactNode; readOnly?: boolean }) {
  api.setReadOnly(readOnly)
  const [bundle, setBundle] = useState<Bundle>(api.emptyBundle())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    async function run() {
      try {
        const next = PREVIEW ? await loadPreview() : await api.loadBundle()
        if (alive) {
          setBundle(next)
          setError(null)
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Não foi possível carregar os dados.')
      } finally {
        if (alive) setLoading(false)
      }
    }
    void run()
    return () => {
      alive = false
    }
  }, [])

  // App instalado fica aberto em segundo plano: ao voltar para ele, busca os dados de novo.
  useEffect(() => {
    if (PREVIEW) return
    let last = Date.now()
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 20000) return
      last = Date.now()
      void api.loadBundle().then(setBundle).catch(() => undefined)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [])

  function commit(next: Bundle) {
    setBundle({ ...next })
  }

  async function reload() {
    const next = await api.loadBundle()
    setBundle(next)
  }

  async function run(work: (current: Bundle) => Promise<Bundle | void> | Bundle | void) {
    // Pastor: só visualização. Nada é gravado (o banco também bloqueia).
    if (readOnly) return
    setError(null)
    try {
      if (PREVIEW) {
        const next = structuredClone(bundle)
        const result = await work(next)
        commit(result || next)
      } else {
        await work(bundle)
        await reload()
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível salvar.'
      setError(message)
      throw err
    }
  }

  const value: DataValue = {
    loading,
    error,
    bundle,
    savePost: (post, assignees) => run(async (current) => {
      if (PREVIEW) {
        const exists = current.posts.some((item) => item.id === post.id)
        current.posts = exists ? current.posts.map((item) => (item.id === post.id ? post : item)) : [...current.posts, post]
        current.tasks = syncGeneratedTasks(current.tasks, post, assignees)
        return current
      }
      await api.savePost(post, assignees)
    }),
    removePost: (id) => run(async (current) => {
      if (PREVIEW) {
        current.posts = current.posts.filter((post) => post.id !== id)
        current.tasks = current.tasks.filter((task) => task.post_id !== id)
        return current
      }
      await api.removePost(id)
    }),
    setCover: async (postId, file) => {
      setError(null)
      try {
        if (PREVIEW) {
          const url = await readFile(file)
          setBundle((current) => ({
            ...current,
            posts: current.posts.map((post) => (post.id === postId ? { ...post, cover_url: url } : post)),
          }))
          return url
        }
        const url = await api.uploadCover(postId, file)
        setBundle(await api.loadBundle())
        return url
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Não foi possível salvar a capa.'
        setError(message)
        throw err
      }
    },
    toggleCheck: (postId, index) => run(async (current) => {
      const post = current.posts.find((item) => item.id === postId)
      if (!post) return current
      const checklist = post.checklist.map((item, itemIndex) => itemIndex === index ? { ...item, done: !item.done } : item)
      const next = { ...post, checklist }
      if (PREVIEW) {
        current.posts = current.posts.map((item) => (item.id === postId ? next : item))
        return current
      }
      await api.savePost(next)
    }),
    saveIdea: (idea) => run(async (current) => {
      const next = api.normalizeIdea({ ...idea, updated_at: new Date().toISOString() })
      if (PREVIEW) {
        const exists = current.ideas.some((item) => item.id === idea.id)
        current.ideas = exists ? current.ideas.map((item) => (item.id === idea.id ? next : item)) : [next, ...current.ideas]
        current.tasks = syncIdeaDateTasks(current.tasks, next)
        return current
      }
      await api.saveIdea(next)
    }),
    launchIdea: (idea, date) => run(async (current) => {
      const format: PostFormat = idea.format === 'carrossel' ? 'carrossel' : 'reel'
      const post = {
        id: idea.post_id || uid(),
        account: idea.account,
        title: idea.title,
        format,
        status: mapIdeaStatus(idea.status),
        scheduled_date: date,
        scheduled_time: null,
        aspect: aspectForFormat(format),
        legenda: null,
        legenda_whatsapp: null,
        ready_checks: {},
        cover_url: null,
        cover_thumb_url: null,
        drive_url: idea.script_url,
        checklist: defaultChecklist(format),
        note: null,
        date_tag: null,
        updated_by: idea.updated_by,
      }
      const nextIdea = { ...idea, post_id: post.id, suggested_date: date, updated_at: new Date().toISOString() }
      if (PREVIEW) {
        const exists = current.posts.some((item) => item.id === post.id)
        current.posts = exists ? current.posts.map((item) => (item.id === post.id ? post : item)) : [...current.posts, post]
        current.tasks = syncGeneratedTasks(current.tasks, post)
        current.ideas = current.ideas.map((item) => (item.id === idea.id ? api.normalizeIdea(nextIdea) : item))
        current.tasks = syncIdeaDateTasks(current.tasks, api.normalizeIdea(nextIdea))
        return current
      }
      await api.savePost(post)
      await api.saveIdea(api.normalizeIdea(nextIdea))
    }),
    linkTaskToIdea: (taskId, ideaId) => run(async (current) => {
      const task = current.tasks.find((item) => item.id === taskId)
      const idea = current.ideas.find((item) => item.id === ideaId)
      if (!task || !idea) return current
      const next = { ...task, idea_id: idea.id, post_id: task.post_id || idea.post_id }
      if (PREVIEW) {
        current.tasks = current.tasks.map((item) => (item.id === taskId ? next : item))
        return current
      }
      await api.saveTask(next)
    }),
    removeIdea: (id) => run(async (current) => {
      if (PREVIEW) {
        current.ideas = current.ideas.filter((idea) => idea.id !== id)
        return current
      }
      await api.removeIdea(id)
    }),
    setIdeaStatus: (id, status) => run(async (current) => {
      const idea = current.ideas.find((item) => item.id === id)
      if (!idea) return current
      const next = { ...idea, status, updated_at: new Date().toISOString() }
      if (PREVIEW) {
        current.ideas = current.ideas.map((item) => (item.id === id ? next : item))
        return current
      }
      await api.saveIdea(next)
    }),
    toggleHeart: (id) => run(async (current) => {
      const idea = current.ideas.find((item) => item.id === id)
      if (!idea) return current
      const next = { ...idea, heart: !idea.heart }
      if (PREVIEW) {
        current.ideas = current.ideas.map((item) => (item.id === id ? next : item))
        return current
      }
      await api.saveIdea(next)
    }),
    archiveIdea: (id, archived = true) => run(async (current) => {
      const idea = current.ideas.find((item) => item.id === id)
      if (!idea) return current
      const next = { ...idea, archived, updated_at: new Date().toISOString() }
      if (PREVIEW) {
        current.ideas = current.ideas.map((item) => (item.id === id ? next : item))
        return current
      }
      await api.saveIdea(next)
    }),
    saveTask: (task) => run(async (current) => {
      if (PREVIEW) {
        const exists = current.tasks.some((item) => item.id === task.id)
        current.tasks = exists ? current.tasks.map((item) => (item.id === task.id ? task : item)) : [...current.tasks, task]
        return current
      }
      await api.saveTask(task)
    }),
    saveComment: (comment) => run(async (current) => {
      if (PREVIEW) {
        current.comments = [...(current.comments || []), comment]
        return current
      }
      await api.saveComment(comment)
    }),
    linkReportAction: (id, taskId) => run(async (current) => {
      if (PREVIEW) {
        current.report_actions = (current.report_actions || []).map((row) => row.id === id ? { ...row, task_id: taskId } : row)
        return current
      }
      await api.linkReportAction(id, taskId)
    }),
    saveTasks: (tasks) => run(async (current) => {
      if (PREVIEW) {
        for (const task of tasks) {
          const exists = current.tasks.some((item) => item.id === task.id)
          current.tasks = exists ? current.tasks.map((item) => (item.id === task.id ? task : item)) : [...current.tasks, task]
        }
        return current
      }
      for (const task of tasks) await api.saveTask(task)
    }),
    toggleTask: (id) => run(async (current) => {
      const task = current.tasks.find((item) => item.id === id)
      if (!task) return current
      const next = { ...task, done: !task.done }
      if (PREVIEW) {
        current.tasks = current.tasks.map((item) => (item.id === id ? next : item))
        return current
      }
      await api.setTaskDone(id, next.done)
    }),
    removeTask: (id) => run(async (current) => {
      if (PREVIEW) {
        current.tasks = current.tasks.filter((task) => task.id !== id)
        return current
      }
      await api.removeTask(id)
    }),
    stopFixedTask: (fixedId, from) => run(async (current) => {
      if (PREVIEW) {
        current.fixed_tasks = current.fixed_tasks.map((item) => (item.id === fixedId ? { ...item, active: false } : item))
        current.tasks = current.tasks.filter((task) => !(task.fixed_task_id === fixedId && !task.done && (task.origin_date || task.due_date) >= from))
        return current
      }
      await api.stopFixedTask(fixedId, from)
    }),
    saveMonth: (row) => run(async (current) => {
      if (PREVIEW) {
        const exists = current.year_months.some((item) => item.year === row.year && item.month === row.month)
        current.year_months = exists
          ? current.year_months.map((item) => (item.year === row.year && item.month === row.month ? row : item))
          : [...current.year_months, row]
        return current
      }
      await api.saveMonth(row)
    }),
    saveYearDate: (row) => run(async (current) => {
      if (PREVIEW) {
        const exists = current.year_dates.some((item) => item.id === row.id)
        current.year_dates = exists
          ? current.year_dates.map((item) => (item.id === row.id ? row : item))
          : [...current.year_dates, row]
        return current
      }
      await api.saveYearDate(row)
    }),
    removeYearDate: (id) => run(async (current) => {
      if (PREVIEW) {
        current.year_dates = current.year_dates.filter((item) => item.id !== id)
        return current
      }
      await api.removeYearDate(id)
    }),
    saveCommemorative: (row) => run(async (current) => {
      if (PREVIEW) {
        const exists = current.commemorative_dates.some((item) => item.id === row.id)
        current.commemorative_dates = exists
          ? current.commemorative_dates.map((item) => (item.id === row.id ? row : item))
          : [...current.commemorative_dates, row]
        current.tasks = [
          ...current.tasks.filter((task) => task.commemorative_id !== row.id || task.done),
          ...commemorativeTasks([row], todayISO(), addDays(todayISO(), 400), todayISO())
            .filter((task) => !current.tasks.some((item) => item.id === task.id)),
        ]
        return current
      }
      await api.saveCommemorative(row)
    }),
    removeCommemorative: (id) => run(async (current) => {
      if (PREVIEW) {
        current.commemorative_dates = current.commemorative_dates.filter((item) => item.id !== id)
        current.tasks = current.tasks.filter((task) => task.commemorative_id !== id)
        return current
      }
      await api.removeCommemorative(id)
    }),
    // Ao abrir uma semana qualquer, garante que as tarefas das datas comemorativas dela existem.
    ensureWeekTasks: async (from, to) => {
      if (PREVIEW || readOnly) return
      try {
        if ((await api.materializeCommemorative(from, to)) > 0) await reload()
      } catch {
        // A semana abre mesmo sem as tarefas das datas; o próximo carregamento tenta de novo.
      }
    },
    saveNarrative: (body) => run(async (current) => {
      const narrative = { body, updated_by: 'Isabelle' }
      if (PREVIEW) {
        current.narrative = narrative
        return current
      }
      await api.saveNarrative(narrative)
    }),
    reload,
    saveTraga: (text) => run(async (current) => {
      if (!current.goal_config) return current
      const notes: GoalConfig['notes'] = { ...current.goal_config.notes, traga1: text }
      if (PREVIEW) {
        current.goal_config = { ...current.goal_config, notes }
        return current
      }
      await api.saveGoalNotes(current.goal_config.account, notes)
    }),
  }

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

async function loadPreview(): Promise<Bundle> {
  const response = await fetch(`${import.meta.env.BASE_URL}preview-data.json`)
  if (!response.ok) throw new Error('Pré-visualização sem dados.')
  const bundle = (await response.json()) as Bundle
  bundle.ideas = (bundle.ideas || []).map((row) => api.normalizeIdea(row))
  bundle.comments = bundle.comments || []
  bundle.report_actions = bundle.report_actions || []
  bundle.commemorative_dates = bundle.commemorative_dates || []
  maintain(bundle, todayISO())
  return bundle
}

export function useData() {
  const value = useContext(DataContext)
  if (!value) throw new Error('Dados ausentes')
  return value
}
