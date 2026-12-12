import { useState, type FormEvent } from 'react'
import type { DebtInput, PayMethod } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { Field, Input, isoDate, Modal, money, Num } from '../ui'

/** Nasiya formasi: Kassada va zakaz topshirishda ishlatiladi. */
export function DebtForm({ total, prepaid = 0, goods, busy, defaults, onSubmit, onClose }: {
  total: number; prepaid?: number; goods: string[]; busy: boolean
  defaults?: { name: string; phone: string }
  onSubmit: (d: DebtInput) => void; onClose: () => void
}) {
  const [first, setFirst] = useState(defaults?.name ?? '')
  const [last, setLast] = useState('')
  const [phone, setPhone] = useState(defaults?.phone ?? '+998 ')
  const [advance, setAdvance] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const [due, setDue] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 7); return isoDate(d) })
  const remaining = total - prepaid - money(advance)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit({ first_name: first, last_name: last, phone, advance: money(advance), advance_method: method, due_date: due })
  }
  return (
    <Modal title="Nasiyaga sotish" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid2">
          <Field label="Ism"><Input value={first} onValue={setFirst} autoFocus required /></Field>
          <Field label="Familiya"><Input value={last} onValue={setLast} required /></Field>
          <Field label="Telefon raqami"><Input type="tel" value={phone} onValue={setPhone} required /></Field>
          <Field label="Qarzni yopish sanasi"><input type="date" value={due} min={isoDate()} onChange={(e) => setDue(e.target.value)} required /></Field>
          <Field label="Oldindan berilgan avans (so'm)"><Num value={advance} onValue={setAdvance} placeholder="0" /></Field>
          <Field label="Avans to'lovi">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
          </Field>
        </div>
        <h3>Mahsulotlar</h3>
        <ul className="goods">{goods.map((g) => <li key={g}>{g}</li>)}</ul>
        <p>Umumiy summa: <b>{fmtMoney(total)}</b>{prepaid > 0 && <> · oldin to'langan: <b>{fmtMoney(prepaid)}</b></>}</p>
        <p className="total">Qolgan qarz: {fmtMoney(Math.max(0, remaining))}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy || remaining <= 0}>Nasiyaga yozish</button>
        </div>
      </form>
    </Modal>
  )
}
