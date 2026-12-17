import { useState, type FormEvent } from 'react'
import type { Debt, DebtPayment, ManualDebtInput, PayMethod, SmsEntry, SmsPreview, User } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { api, exportCsv, Field, Input, isoDate, Modal, money, Num, Table, Tabs, useAction, useData, useUi } from '../ui'
import { Loans } from './Loans'

const fullName = (d: Debt) => `${d.first_name} ${d.last_name}`.trim()

export function Debts({ user }: { user: User }) {
  const [tab, setTab] = useState<'mijoz' | 'pul'>('mijoz')
  const admin = user.role === 'admin'
  return (
    <section>
      <header className="page">
        <h1>Qarzdorlik</h1>
        {admin && <Tabs value={tab} onChange={setTab} tabs={[['mijoz', 'Mijozlar qarzi'], ['pul', 'Pul qarzi']]} />}
      </header>
      {tab === 'pul' ? <Loans /> : <DebtList admin={admin} />}
    </section>
  )
}

export function DebtList({ admin }: { admin: boolean }) {
  const [debts] = useData<Debt[]>([], 'debts.list')
  const [filter, setFilter] = useState<'ochiq' | 'yopilgan'>('ochiq')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [messaging, setMessaging] = useState<Debt | null>(null)
  const { act, busy } = useAction()
  const { confirm, toast } = useUi()
  const overdue = debts.filter((d) => d.urgency === 'overdue').length

  const smsAll = async () => {
    const count = await api<number>('sms.overdueCount')
    if (!count) return toast("SMS yuboriladigan qarzdor yo'q (bugun yuborilgan bo'lishi mumkin)", 'warn')
    if (!(await confirm(`Muddati o'tgan ${count} ta qarzdorga SMS yuborilsinmi? Har bir SMS pullik.`))) return
    await act(async () => {
      const r = await api<{ sent: number; failed: number; error: string }>('sms.overdue')
      toast(`Yuborildi: ${r.sent} ta${r.failed ? `, yuborilmadi: ${r.failed} ta. ${r.error}` : ''}`, r.failed ? 'warn' : undefined)
    })
  }
  const q = search.trim().toLowerCase()
  const shown = debts.filter((d) => d.status === filter && `${d.first_name} ${d.last_name} ${d.phone}`.toLowerCase().includes(q))
  const total = debts.filter((d) => d.status === 'ochiq').reduce((s, d) => s + d.remaining, 0)
  const selected = debts.find((d) => d.id === open)
  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={() => setAdding(true)}>+ Qarzdor qo'shish</button>
        {admin && overdue > 0 && <button disabled={busy} onClick={smsAll}>Muddati o'tganlarga SMS</button>}
        <Tabs value={filter} onChange={setFilter} tabs={[['ochiq', 'Ochiq qarzlar'], ['yopilgan', 'Yopilgan']]} />
        <Input placeholder="Ism yoki telefon bo'yicha qidirish..." value={search} onValue={setSearch} />
        <button onClick={() => exportCsv('qarzlar', ['Ism', 'Familiya', 'Telefon', 'Mahsulotlar', 'Summa', "To'langan", 'Qolgan', 'Muddat'],
          shown.map((d) => [d.first_name, d.last_name, d.phone, d.items, d.total, d.advance + d.paid, d.remaining, d.due_date]))}>Excel'ga chiqarish</button>
        <span className="total">Jami qarzdorlik: {fmtMoney(total)}</span>
      </div>
      <Table head={['Mijoz', 'Telefon', 'Mahsulot / izoh', 'Summa', "To'langan", 'Qolgan qarz', 'Muddat', '']} empty="Qarz yo'q">
        {shown.map((d) => (
          <tr key={d.id} className={d.urgency === 'overdue' ? 'bad' : d.urgency === 'soon' ? 'warn' : ''}>
            <td>{d.first_name} {d.last_name}</td><td>{d.phone}</td><td>{d.items}</td>
            <td>{fmtMoney(d.total)}</td><td>{fmtMoney(d.advance + d.paid)}</td><td><b>{fmtMoney(d.remaining)}</b></td>
            <td>
              {d.due_date}{' '}
              {d.urgency === 'overdue' && <span className="badge bad">muddati o'tgan</span>}
              {d.urgency === 'soon' && <span className="badge warn">yaqin</span>}
              {d.last_sms && <small className="muted block">SMS: {d.last_sms.slice(0, 16)}</small>}
            </td>
            <td className="row-actions">
              <button onClick={() => setOpen(d.id)}>{d.status === 'ochiq' ? "To'lov" : 'Tarix'}</button>
              {d.status === 'ochiq' && <button onClick={() => setMessaging(d)}>SMS</button>}
            </td>
          </tr>
        ))}
      </Table>
      {selected && <DebtModal debt={selected} admin={admin} onClose={() => setOpen(null)} />}
      {adding && <AddDebt onClose={() => setAdding(false)} />}
      {messaging && <SmsModal debt={messaging} admin={admin} onClose={() => setMessaging(null)} />}
    </>
  )
}

export function DebtModal({ debt, admin, onClose }: { debt: Debt; admin: boolean; onClose: () => void }) {
  const [history] = useData<DebtPayment[]>([], 'debts.payments', debt.id)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const { act, busy } = useAction()
  const { confirm } = useUi()
  const pay = async (sum: number) => {
    if (await act(() => api('debts.pay', debt.id, sum, method), "To'lov qabul qilindi")) setAmount('')
  }
  const submit = (e: FormEvent) => { e.preventDefault(); pay(money(amount)) }
  return (
    <Modal title={fullName(debt)} onClose={onClose}>
      <p>{debt.phone} · muddat: {debt.due_date}</p>
      <p>Summa: {fmtMoney(debt.total)} · Qolgan: <b>{fmtMoney(debt.remaining)}</b></p>
      {debt.items && <p>{debt.items}</p>}
      <p className="muted">Yozilgan: {debt.created_at.slice(0, 16)}{debt.user_name && `, ${debt.user_name}`}</p>
      {admin && debt.sale_id === null && debt.status === 'ochiq' && debt.paid === 0 && (
        <button className="link" onClick={async () => {
          if (!(await confirm(`${debt.first_name}: ${fmtMoney(debt.total)} qarz yozuvi bekor qilinsinmi?`))) return
          if (await act(() => api('debts.cancel', debt.id), 'Qarz bekor qilindi')) onClose()
        }}>Xato yozilgan: bekor qilish</button>
      )}
      {debt.status === 'ochiq' && (
        <form onSubmit={submit}>
          <div className="grid2">
            <Field label="To'lov summasi"><Num value={amount} onValue={setAmount} autoFocus /></Field>
            <Field label="To'lov turi">
              <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
            </Field>
          </div>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => pay(debt.remaining)}>To'liq yopish</button>
            <button className="primary" disabled={busy || !money(amount)}>Qisman to'lash</button>
          </div>
        </form>
      )}
      <h3>To'lovlar tarixi</h3>
      <Table head={['Sana va vaqt', 'Summa', 'Turi', 'Kim']}>
        {[
          ...(debt.advance > 0 ? [<tr key="advance"><td>{debt.created_at}</td><td>{fmtMoney(debt.advance)}</td><td>avans</td><td /></tr>] : []),
          ...history.map((p) => <tr key={p.id}><td>{p.created_at}</td><td>{fmtMoney(p.amount)}</td><td>{p.method}</td><td>{p.user_name}</td></tr>)
        ]}
      </Table>
    </Modal>
  )
}

export function AddDebt({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState({ first_name: '', last_name: '', phone: '+998 ', amount: '', due_date: '', note: '', advance: '' })
  const [method, setMethod] = useState<PayMethod>('naqd')
  const left = Math.max(0, money(d.amount) - (money(d.advance) || 0)) || 0
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch })
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const input: ManualDebtInput = { ...d, amount: money(d.amount), advance: money(d.advance) || 0, advance_method: method }
    if (await act(() => api('debts.add', input), 'Qarzdor qo\'shildi')) onClose()
  }
  return (
    <Modal title="Yangi qarzdor" onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Ism"><Input value={d.first_name} onValue={(first_name) => set({ first_name })} autoFocus required /></Field>
          <Field label="Familiya"><Input value={d.last_name} onValue={(last_name) => set({ last_name })} /></Field>
          <Field label="Telefon"><Input type="tel" value={d.phone} onValue={(phone) => set({ phone })} required /></Field>
          <Field label="Qarz summasi (so'm)"><Num value={d.amount} onValue={(amount) => set({ amount })} required /></Field>
          <Field label="Boshlang'ich to'lov (so'm)"><Num value={d.advance} onValue={(advance) => set({ advance })} placeholder="0" /></Field>
          <Field label="To'lov turi">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
          </Field>
          <Field label="Qaytarish muddati">
            <input type="date" required value={d.due_date} min={isoDate()} onChange={(e) => set({ due_date: e.target.value })} />
          </Field>
          <Field label="Nima uchun"><Input value={d.note} onValue={(note) => set({ note })} /></Field>
        </div>
        <p className="total">Qoladigan qarz: {fmtMoney(left)}</p>
        <p className="muted">
          Boshlang'ich to'lov hozir olingan pul sifatida kassaga yoziladi. Ombor va savdoga ta'sir qilmaydi. Mahsulot nasiyaga berilayotgan bo'lsa,
          avval uni Kassada savatga qo'shib, keyin «Nasiya» ni bosing.
        </p>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

function SmsModal({ debt, admin, onClose }: { debt: Debt; admin: boolean; onClose: () => void }) {
  const [info] = useData<SmsPreview | null>(null, 'sms.preview', debt.id)
  const [log] = useData<SmsEntry[]>([], 'sms.log', debt.id)
  const [edited, setEdited] = useState<string | null>(null)
  const { act, busy } = useAction()
  const { toast } = useUi()
  if (!info) return null
  const text = edited ?? info.text
  const send = async () => {
    if (await act(() => api('sms.send', debt.id, edited ?? undefined), 'SMS yuborildi')) onClose()
  }
  return (
    <Modal title={`${fullName(debt)}: SMS`} onClose={onClose}>
      <p>Raqam: <b>{info.phone ? `+${info.phone}` : debt.phone}</b></p>
      <Field label="Matn"><textarea rows={4} value={text} readOnly={!admin} onChange={(e) => setEdited(e.target.value)} /></Field>
      {!info.phone && <p className="neg">Telefon raqami to'liq emas.</p>}
      {!info.configured && <p className="muted">SMS xizmati ulanmagan. Matnni nusxalab, telefoningizdan yuborishingiz mumkin.</p>}
      {info.last?.slice(0, 10) === isoDate() && <p className="neg">Bu mijozga bugun SMS yuborilgan.</p>}
      <div className="actions">
        <button onClick={() => navigator.clipboard.writeText(text).then(() => toast('Matn nusxalandi'), () => toast("Nusxalab bo'lmadi", 'error'))}>
          Matnni nusxalash
        </button>
        <button className="primary" disabled={busy || !info.phone || !info.configured || !text.trim()} onClick={send}>SMS yuborish</button>
      </div>
      {log.length > 0 && (
        <Table head={['Yuborilgan', 'Matn', 'Kim']}>
          {log.map((l) => <tr key={l.id}><td>{l.created_at.slice(0, 16)}</td><td>{l.text}</td><td>{l.user_name}</td></tr>)}
        </Table>
      )}
    </Modal>
  )
}
