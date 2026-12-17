import { useState } from 'react'
import type { PayrollRow, Shift } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { exportCsv, rangeOf, useData } from '../ui'
import { Days, Panel, PeriodSelect, Row } from './Panel'
import { Visits } from './Payroll'

/** Moliya → Kassirlar. Faqat ko'rish: smena Kassadan ochiladi va yopiladi. */
export function Cashiers() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [who, setWho] = useState('hammasi')
  const [all] = useData<Shift[]>([], 'shift.list')
  const [pay] = useData<PayrollRow[]>([], 'payroll.report', range.from, range.to)
  // Soatbay xodimlarning shu kundagi ish vaqti va puli
  const worked = (date: string) => pay.filter((p) => p.pay_type === 'soat' && (who === 'hammasi' || p.full_name === who))
    .flatMap((p) => p.days.filter((d) => d.date === date && d.visits.length).map((d) => ({ person: p, day: d })))
  const inRange = all.filter((s) => s.opened_at.slice(0, 10) >= range.from && s.opened_at.slice(0, 10) <= range.to)
  const names = [...new Set(inRange.map((s) => s.user_name))]
  const shifts = inRange.filter((s) => who === 'hammasi' || s.user_name === who)
  const sum = (list: Shift[], key: 'sales' | 'revenue' | 'cash' | 'card' | 'credit') => list.reduce((a, s) => a + s[key], 0)

  return (
    <Panel title="Kassirlar" empty={!shifts.length && "Bu davrda smena yo'q."}
      stats={[['Savdo', fmtMoney(sum(shifts, 'revenue'))], ['Cheklar', `${sum(shifts, 'sales')} ta`],
        ['Naqd / Karta / Nasiya', `${fmtMoney(sum(shifts, 'cash'))} / ${fmtMoney(sum(shifts, 'card'))} / ${fmtMoney(sum(shifts, 'credit'))}`]]}
      tools={<>
        <select aria-label="Kassir" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="hammasi">Barcha kassir</option>
          {names.map((n) => <option key={n}>{n}</option>)}
        </select>
        <PeriodSelect value={range} onChange={setRange} />
        <button onClick={() => exportCsv(`kassirlar-${range.from}-${range.to}`,
          ['Kassir', 'Boshlandi', 'Tugadi', 'Cheklar', 'Savdo', 'Naqd', 'Karta', 'Nasiya', "Kassada bo'lishi kerak", 'Izoh'],
          shifts.map((s) => [s.user_name, s.opened_at, s.closed_at, s.sales, s.revenue, s.cash, s.card, s.credit, s.expected, s.note]))}>Excel</button>
      </>}>
      <Days rows={shifts} date={(s) => s.opened_at} total={(list) => fmtMoney(sum(list, 'revenue'))}
        head={(date) => worked(date).map(({ person, day }) => (
          <Row key={`haq-${person.user_id}`} icon="⏱" title={<>{person.full_name} <span>— soatbay ish haqi ({fmtMoney(person.hour_rate)} / soat)</span></>}
            sub={<Visits day={day} />} amount={<b>{fmtMoney(day.earned)}</b>} note="kunlik ish haqi" />
        ))}
        render={(s) => (
        <Row key={s.id} icon={s.user_name.slice(0, 1).toUpperCase()}
          title={<>{s.user_name} <span>— {s.opened_at.slice(11, 16)} dan {s.closed_at ? `${s.closed_at.slice(0, 10) === s.opened_at.slice(0, 10) ? s.closed_at.slice(11, 16) : s.closed_at.slice(0, 16)} gacha` : ''}</span>
            {!s.closed_at && <span className="badge warn">ishlayapti</span>}</>}
          sub={<>
            {s.sales} ta chek · Naqd {fmtMoney(s.cash)} · Karta {fmtMoney(s.card)} · Nasiya {fmtMoney(s.credit)}
            {s.note && <span className="block">{s.note}</span>}
          </>}
          amount={<b>{fmtMoney(s.revenue)}</b>} note={`kassada bo'lishi kerak: ${fmtMoney(s.expected ?? 0)}`} />
      )} />
    </Panel>
  )
}
