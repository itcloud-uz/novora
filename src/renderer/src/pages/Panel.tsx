import { type ReactNode } from 'react'
import { rangeOf } from '../ui'

/** Moliya bo'limlarining bir xil ko'rinishi: sarlavha va filtrlar, jami kartochkalar, kunlar bo'yicha ro'yxat. */

export type Range = ReturnType<typeof rangeOf>
export type Stat3 = [label: string, value: string, tone?: 'pos' | 'neg']

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr']
export const dayName = (day: string) => `${Number(day.slice(8))}-${MONTHS[Number(day.slice(5, 7)) - 1]}, ${day.slice(0, 4)}`

export function Panel({ title, tools, stats, empty, children }: {
  title: string; tools?: ReactNode; stats?: Stat3[]; empty?: string | false; children?: ReactNode
}) {
  return (
    <div className="history">
      <div className="history-head"><h3>{title}</h3>{tools}</div>
      {stats && (
        <div className="history-totals">
          {stats.map(([label, value, tone]) => <div key={label}><small>{label}</small><b className={tone}>{value}</b></div>)}
        </div>
      )}
      {empty && <p className="muted history-empty">{empty}</p>}
      {children}
    </div>
  )
}

/** Davr ro'yxati; «Oraliq» tanlansa ikkita sana chiqadi. */
export function PeriodSelect({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <>
      <select aria-label="Davr" value={value.preset} onChange={(e) => {
        const preset = e.target.value as Range['preset']
        onChange(preset === 'oraliq' ? { ...value, preset } : rangeOf(preset))
      }}>
        <option value="bugun">Bugun</option><option value="hafta">Shu hafta</option><option value="oy">Shu oy</option><option value="oraliq">Oraliq</option>
      </select>
      {value.preset === 'oraliq' && (
        <>
          <input type="date" aria-label="Boshlanish" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
          <input type="date" aria-label="Tugash" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
        </>
      )}
    </>
  )
}

/** Yozuvlarni kunlarga ajratadi; `total` berilsa, har kun yonida jami chiqadi. */
export function Days<T>({ rows, date, total, head, render }: {
  rows: T[]; date: (row: T) => string; total?: (list: T[]) => ReactNode; head?: (day: string) => ReactNode; render: (row: T) => ReactNode
}) {
  const days = [...new Set(rows.map((r) => date(r).slice(0, 10)))]
  return (
    <>
      {days.map((day) => {
        const list = rows.filter((r) => date(r).startsWith(day))
        return (
          <div key={day}>
            <div className="history-day"><b>{dayName(day)}</b><span>{total?.(list)}</span></div>
            {head?.(day)}
            {list.map(render)}
          </div>
        )
      })}
    </>
  )
}

export function Row({ icon, tone = 'info', title, sub, actions, amount, note, dim }: {
  icon: string; tone?: 'kirim' | 'chiqim' | 'info'; title: ReactNode; sub?: ReactNode; actions?: ReactNode
  amount?: ReactNode; note?: ReactNode; dim?: boolean
}) {
  return (
    <div className={`op${dim ? ' cancelled' : ''}`}>
      <i className={`op-icon ${tone}`} aria-hidden>{icon}</i>
      <div className="op-text"><b>{title}</b>{sub && <small>{sub}</small>}</div>
      {actions && <div className="op-actions">{actions}</div>}
      <div className="op-sum">{amount}{note && <small>{note}</small>}</div>
    </div>
  )
}
