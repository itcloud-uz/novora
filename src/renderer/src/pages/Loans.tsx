import { useState, type FormEvent } from 'react'
import type { Loan, LoanPayment, PayMethod } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { api, Field, Input, isoDate, Modal, money, Num, Table, Tabs, useAction, useData, useUi } from '../ui'

const DIRECTION: Record<Loan['direction'], string> = { berdik: 'Biz berdik', oldik: 'Biz oldik' }

/** Mahsulotsiz pul qarzi: kimgadir berilgan yoki kimdandir olingan pul. */
export function Loans() {
  const [loans] = useData<Loan[]>([], 'loans.list')
  const [filter, setFilter] = useState<'ochiq' | 'yopilgan'>('ochiq')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const shown = loans.filter((l) => (filter === 'ochiq') === (l.remaining > 0))
  const sum = (direction: Loan['direction']) => loans.filter((l) => l.direction === direction).reduce((s, l) => s + l.remaining, 0)
  const selected = loans.find((l) => l.id === open)
  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={() => setAdding(true)}>+ Pul qarzi qo'shish</button>
        <Tabs value={filter} onChange={setFilter} tabs={[['ochiq', 'Ochiq qarzlar'], ['yopilgan', 'Yopilgan']]} />
        <span className="total">Bizga qarz: {fmtMoney(sum('berdik'))} · Biz qarzmiz: {fmtMoney(sum('oldik'))}</span>
      </div>
      <Table head={['Kim', 'Telefon', 'Turi', 'Izoh', 'Summa', "To'langan", 'Qolgan', 'Muddat', '']} empty="Qarz yo'q">
        {shown.map((l) => (
          <tr key={l.id} className={l.remaining > 0 && l.due_date && l.due_date < isoDate() ? 'bad' : ''}>
            <td>{l.name}</td><td>{l.phone}</td><td><span className="badge">{DIRECTION[l.direction]}</span></td><td>{l.note}</td>
            <td>{fmtMoney(l.amount)}</td><td>{fmtMoney(l.paid)}</td><td><b>{fmtMoney(l.remaining)}</b></td><td>{l.due_date || '—'}</td>
            <td><button onClick={() => setOpen(l.id)}>{l.remaining > 0 ? "To'lov" : 'Tarix'}</button></td>
          </tr>
        ))}
      </Table>
      {adding && <LoanForm onClose={() => setAdding(false)} />}
      {selected && <LoanModal loan={selected} onClose={() => setOpen(null)} />}
    </>
  )
}

function LoanForm({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState({ direction: 'berdik' as Loan['direction'], name: '', phone: '+998 ', amount: '', method: 'naqd' as PayMethod, due_date: '', note: '' })
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch })
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const input = { ...d, phone: d.phone.trim() === '+998' ? '' : d.phone, amount: money(d.amount) }
    if (await act(() => api('loans.add', input), 'Qarz yozildi')) onClose()
  }
  return (
    <Modal title="Yangi pul qarzi" onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Turi">
            <select value={d.direction} onChange={(e) => set({ direction: e.target.value as Loan['direction'] })}>
              <option value="berdik">Biz qarz berdik</option><option value="oldik">Biz qarz oldik</option>
            </select>
          </Field>
          <Field label="Kim"><Input value={d.name} onValue={(name) => set({ name })} autoFocus required /></Field>
          <Field label="Telefon"><Input type="tel" value={d.phone} onValue={(phone) => set({ phone })} /></Field>
          <Field label="Summa (so'm)"><Num value={d.amount} onValue={(amount) => set({ amount })} required /></Field>
          <Field label="To'lov turi">
            <select value={d.method} onChange={(e) => set({ method: e.target.value as PayMethod })}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
          </Field>
          <Field label="Qaytarish muddati"><input type="date" value={d.due_date} onChange={(e) => set({ due_date: e.target.value })} /></Field>
        </div>
        <Field label="Izoh"><Input value={d.note} onValue={(note) => set({ note })} /></Field>
        <p className="muted">{d.direction === 'berdik' ? 'Pul kassadan chiqim bo\'lib yoziladi.' : 'Pul kassaga kirim bo\'lib yoziladi.'}</p>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

function LoanModal({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const [history] = useData<LoanPayment[]>([], 'loans.payments', loan.id)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const { act, busy } = useAction()
  const { confirm } = useUi()
  const pay = async (sum: number) => {
    if (await act(() => api('loans.pay', loan.id, sum, method), "To'lov yozildi")) setAmount('')
  }
  const submit = (e: FormEvent) => { e.preventDefault(); pay(money(amount)) }
  return (
    <Modal title={loan.name} onClose={onClose}>
      <p>{DIRECTION[loan.direction]}: {fmtMoney(loan.amount)} · Qolgan: <b>{fmtMoney(loan.remaining)}</b></p>
      <p className="muted">Yozilgan: {loan.created_at.slice(0, 16)}{loan.user_name && `, ${loan.user_name}`}</p>
      {loan.paid === 0 && (
        <button className="link" onClick={async () => {
          if (!(await confirm(`${loan.name}: ${fmtMoney(loan.amount)} qarz yozuvi bekor qilinsinmi?`))) return
          if (await act(() => api('loans.cancel', loan.id), 'Qarz bekor qilindi')) onClose()
        }}>Xato yozilgan: bekor qilish</button>
      )}
      {loan.remaining > 0 && (
        <form onSubmit={submit}>
          <div className="grid2">
            <Field label="To'lov summasi"><Num value={amount} onValue={setAmount} autoFocus /></Field>
            <Field label="To'lov turi">
              <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
            </Field>
          </div>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => pay(loan.remaining)}>To'liq yopish</button>
            <button className="primary" disabled={busy || !money(amount)}>Qisman to'lash</button>
          </div>
        </form>
      )}
      <h3>To'lovlar tarixi</h3>
      <Table head={['Sana va vaqt', 'Summa', 'Turi', 'Kim', '']} empty="To'lov yo'q">
        {history.map((p) => (
          <tr key={p.id} className={p.cancelled_at ? 'cancelled' : ''}>
            <td>{p.created_at}</td><td>{fmtMoney(p.amount)}</td><td>{p.method}</td><td>{p.user_name}</td>
            <td>{!p.cancelled_at && (
              <button onClick={async () => (await confirm(`${fmtMoney(p.amount)} to'lov bekor qilinsinmi?`))
                && act(() => api('loans.paymentCancel', p.id), 'Bekor qilindi')}>Bekor qilish</button>
            )}</td>
          </tr>
        ))}
      </Table>
    </Modal>
  )
}
