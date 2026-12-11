import { addDays, dm, MONTHS_FULL, startOfWeek, weekMonth, weeksOfMonth } from '@/lib/dates'

// Navegador de semana (setas ficam em cada aba; aqui ano, mês e semana), usado em Tarefas e em Semana.
export function WeekPicker({ monday, today, onPick }: { monday: string; today: string; onPick: (monday: string) => void }) {
  const { year, month } = weekMonth(monday)
  const thisYear = Number(today.slice(0, 4))
  const years = Array.from({ length: 8 }, (_, index) => thisYear - 1 + index)
  if (!years.includes(year)) years.push(year)
  const weeks = weeksOfMonth(year, month)

  function goTo(nextYear: number, nextMonth: number) {
    const list = weeksOfMonth(nextYear, nextMonth)
    const current = startOfWeek(today)
    onPick(list.includes(current) ? current : list[0])
  }

  return (
    <div className="week-pick" role="group" aria-label="Ir para uma semana">
      <select className="sel" aria-label="Ano" value={year} onChange={(event) => goTo(Number(event.target.value), month)}>
        {years.sort().map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <select className="sel" aria-label="Mês" value={month} onChange={(event) => goTo(year, Number(event.target.value))}>
        {MONTHS_FULL.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
      </select>
      <select className="sel" aria-label="Semana" value={monday} onChange={(event) => onPick(event.target.value)}>
        {weeks.map((item, index) => <option key={item} value={item}>{`Semana ${index + 1} · ${dm(item)} a ${dm(addDays(item, 6))}`}</option>)}
      </select>
    </div>
  )
}
