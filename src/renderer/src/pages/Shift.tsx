import { useState, type FormEvent } from 'react'
import type { Shift, User } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { api, Field, Input, money, Num, Table, useAction, useData, useUi } from '../ui'

const SOURCE: Record<string, string> = {
  sotuv: 'Naqd sotuv', qarz: "Qarz to'lovi", avans: 'Avanslar', xarid: 'Xomashyo xaridi', rasxod: 'Rasxodlar', qaytarish: 'Qaytarishlar'
}

export function difference(s: Shift) {
  if (s.counted === null) return <span className="muted">sanalmadi</span>
  const diff = (s.counted ?? 0) - (s.expected ?? 0)
  if (!diff) return <span className="pos">mos keldi</span>
  return <span className={diff < 0 ? 'neg' : 'pos'}>{diff < 0 ? 'kamomad' : 'ortiqcha'} {fmtMoney(Math.abs(diff))}</span>
}

export function ShiftPanel({ user }: { user: User }) {
  const [shift] = useData<Shift | null | undefined>(undefined, 'shift.current')
  const [cash, setCash] = useState('')
  const [note, setNote] = useState('')
  const [closed, setClosed] = useState<Shift | null>(null)
  const { act, busy } = useAction()
  const { confirm } = useUi()
  const admin = user.role === 'admin'

  const open = async (e: FormEvent) => {
    e.preventDefault()
    if (await act(() => api('shift.open', money(cash)), 'Smena ochildi')) { setCash(''); setClosed(null) }
  }
  const close = async (e: FormEvent) => {
    e.preventDefault()
    if (!(await confirm(`Kassada ${fmtMoney(money(cash))} sanaldi. Smena yopilsinmi?`))) return
    let result: Shift | undefined
    if (await act(async () => { result = await api<Shift>('shift.close', money(cash), note) }, 'Smena yopildi')) {
      setCash('')
      setNote('')
      setClosed(result!)
    }
  }

  return (
    <>
      {closed && (
        <div className="panel">
          <h3>Yopilgan smena</h3>
          <p>Kutilgan: <b>{fmtMoney(closed.expected ?? 0)}</b> · Sanalgan: <b>{fmtMoney(closed.counted ?? 0)}</b> · {difference(closed)}</p>
        </div>
      )}
      {shift === null && (
        <form className="inline-form" onSubmit={open}>
          <Field label="Kassadagi boshlang'ich naqd pul (so'm)"><Num value={cash} onValue={setCash} required autoFocus /></Field>
          <button className="primary" disabled={busy}>Smenani ochish</button>
        </form>
      )}
      {shift && (
        <>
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
          <form className="inline-form" onSubmit={close}>
            <Field label="Kassadagi naqd pulni sanab yozing (so'm)"><Num value={cash} onValue={setCash} required /></Field>
            <Field label="Izoh"><Input value={note} onValue={setNote} /></Field>
            <button className="primary" disabled={busy}>Smenani yopish</button>
          </form>
        </>
      )}
      <p className="muted">Naqd sotuv, qarz to'lovi, avans, naqd xarid va rasxodlar hisobga olinadi.</p>
      {admin && <History />}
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
