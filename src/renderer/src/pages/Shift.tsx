import type { Shift } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { Table, useData } from '../ui'

const SOURCE: Record<string, string> = {
  sotuv: 'Naqd sotuv', qarz: "Qarz to'lovi", avans: 'Avanslar', xarid: 'Xomashyo xaridi', rasxod: 'Rasxodlar', qaytarish: 'Qaytarishlar'
}

export function difference(s: Shift) {
  if (s.counted === null) return <span className="muted">sanalmadi</span>
  const diff = (s.counted ?? 0) - (s.expected ?? 0)
  if (!diff) return <span className="pos">mos keldi</span>
  return <span className={diff < 0 ? 'neg' : 'pos'}>{diff < 0 ? 'kamomad' : 'ortiqcha'} {fmtMoney(Math.abs(diff))}</span>
}

/** Faqat ko'rish: smena Kassadan ochiladi va yopiladi. */
export function ShiftPanel() {
  const [shift] = useData<Shift | null | undefined>(undefined, 'shift.current')
  return (
    <>
      {shift && (
        <div className="panel">
          <h3>Ochiq smena: {shift.user_name}</h3>
          <p>Ochilgan: {shift.opened_at} · boshlang'ich pul: {fmtMoney(shift.opening_cash)}</p>
          {shift.moves && (
            <>
              {shift.moves.map((m) => <p key={m.source}>{SOURCE[m.source] ?? m.source}: {fmtMoney(m.amount)}</p>)}
              <p className="total">Kassada bo'lishi kerak: {fmtMoney(shift.expected ?? 0)}</p>
            </>
          )}
        </div>
      )}
      <p className="muted">Smena Kassada ochiladi va yopiladi. Naqd sotuv, qarz to'lovi, avans, naqd xarid va rasxodlar hisobga olinadi.</p>
      <History />
    </>
  )
}

function History() {
  const [shifts] = useData<Shift[]>([], 'shift.list')
  return (
    <>
      <h3>Smenalar tarixi</h3>
      <Table head={['Ochgan', 'Ochilgan', 'Yopilgan', 'Yopgan', "Boshlang'ich", 'Kutilgan', 'Sanalgan', 'Natija', 'Izoh']}>
        {shifts.filter((s) => s.closed_at).map((s) => (
          <tr key={s.id}>
            <td>{s.user_name}</td><td>{s.opened_at.slice(0, 16)}</td><td>{s.closed_at!.slice(0, 16)}</td><td>{s.closed_by_name}</td>
            <td>{fmtMoney(s.opening_cash)}</td><td>{fmtMoney(s.expected ?? 0)}</td><td>{s.counted === null ? '—' : fmtMoney(s.counted)}</td>
            <td>{difference(s)}</td><td>{s.note}</td>
          </tr>
        ))}
      </Table>
    </>
  )
}
