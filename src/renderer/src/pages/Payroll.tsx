import { useState } from 'react'
import type { PayrollDay, PayrollRow } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { exportCsv, rangeOf, useData } from '../ui'
import { Days, Panel, PeriodSelect, Row } from './Panel'

export const hours = (minutes: number) => `${Math.floor(minutes / 60)} soat ${minutes % 60} daq`
export const payLabel = (p: Pick<PayrollRow, 'pay_type' | 'salary' | 'hour_rate' | 'percent' | 'item_rate'>) =>
  p.pay_type === 'soat' ? `Soatbay: ${fmtMoney(p.hour_rate)} / soat` : p.pay_type === 'foiz' ? `Foizli: savdodan ${p.percent}%`
    : p.pay_type === 'dona' ? `Donabay: ${fmtMoney(p.item_rate)} / dona`
    : p.salary ? `Oylik: ${fmtMoney(p.salary)}` : 'Oylik belgilanmagan'

/** Soatbay xodimning bir kunlik ishlagan oraliqlari, har birining vaqti va puli, ostida kunlik jami. */
export function Visits({ day }: { day: PayrollDay }) {
  return (
    <>
      {day.visits.map((v, i) => (
        <span className="block" key={i}>
          {v.from} – {v.lost ? 'tugatilmagan' : v.to ?? 'hozir (ishlayapti)'} · {v.minutes ? hours(v.minutes) : '1 daqiqadan kam'} · {fmtMoney(v.earned)}
        </span>
      ))}
      <b className="block">Kun jami: {hours(day.minutes)}</b>
    </>
  )
}

/** Moliya → Ish haqi: har xodimga hisoblangan va to'langan pul, ostida kunlar bo'yicha. */
export function Payroll() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [who, setWho] = useState(0)
  const [all] = useData<PayrollRow[]>([], 'payroll.report', range.from, range.to)
  const people = all.filter((p) => !who || p.user_id === who)
  // Oylik maosh faqat «Shu oy» tanlanganda hisobga qo'shiladi
  const due = (p: PayrollRow) => p.earned + (p.pay_type === 'oylik' && range.preset === 'oy' ? p.salary : 0)
  const known = (p: PayrollRow) => p.pay_type !== 'oylik' || range.preset === 'oy'
  const sum = (f: (p: PayrollRow) => number) => people.reduce((a, p) => a + f(p), 0)
  const rows = people.flatMap((p) => p.days.map((d) => ({ ...d, person: p })))
    .sort((a, b) => b.date.localeCompare(a.date))
  const times = (d: PayrollDay) => d.visits.map((v) => `${v.from}–${v.lost ? 'tugatilmagan' : v.to ?? 'ishlayapti'}`).join(', ')
  return (
    <>
      <Panel title="Ish haqi" empty={!people.length && "Xodim yo'q. Xodimlar bo'limida qo'shing."}
        stats={[['Hisoblandi', fmtMoney(sum(due))], ["To'landi", fmtMoney(sum((p) => p.paid))], ['Qoldi', fmtMoney(sum(due) - sum((p) => p.paid)), 'neg']]}
        tools={<>
          <select aria-label="Xodim" value={who} onChange={(e) => setWho(Number(e.target.value))}>
            <option value={0}>Barcha xodimlar</option>
            {all.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name}</option>)}
          </select>
          <PeriodSelect value={range} onChange={setRange} />
          <button onClick={() => exportCsv(`ish-haqi-${range.from}-${range.to}`,
            ['Sana', 'Xodim', 'Turi', 'Vaqt', 'Ish soati', 'Sotuvlar', 'Dona', 'Savdo', 'Hisoblandi'],
            rows.map((r) => [r.date, r.person.full_name, payLabel(r.person), times(r), hours(r.minutes), r.sales, r.items, r.revenue, r.earned]))}>Excel</button>
        </>}>
        {people.map((p) => (
          <Row key={p.user_id} icon="●" title={p.full_name}
            sub={[payLabel(p), p.pay_type === 'soat' && hours(p.minutes), p.pay_type === 'foiz' && `savdo: ${fmtMoney(p.revenue)}`, p.pay_type === 'dona' && `sotildi: ${p.items} dona`,
              p.paid > 0 && `to'langan: ${fmtMoney(p.paid)}`].filter(Boolean).join(' · ')}
            amount={<b>{known(p) ? fmtMoney(due(p)) : '—'}</b>} note={known(p) && `qoldi: ${fmtMoney(due(p) - p.paid)}`} />
        ))}
      </Panel>
      {rows.length > 0 && (
        <Panel title="Kunlar bo'yicha">
          <Days rows={rows} date={(r) => r.date} total={(list) => fmtMoney(list.reduce((a, r) => a + r.earned, 0))} render={(r) => (
            <Row key={`${r.person.user_id}-${r.date}`} icon={r.person.pay_type === 'foiz' ? '%' : r.person.pay_type === 'dona' ? '№' : '⏱'} title={r.person.full_name}
              sub={r.person.pay_type === 'soat' ? <Visits day={r} />
                : [times(r), r.minutes > 0 && hours(r.minutes), r.person.pay_type === 'foiz' && `${r.sales} ta chek, ${fmtMoney(r.revenue)}`,
                  r.person.pay_type === 'dona' && `${r.sales} ta chek, ${r.items} dona`].filter(Boolean).join(' · ')}
              amount={<b>{fmtMoney(r.earned)}</b>} />
          )} />
        </Panel>
      )}
    </>
  )
}
