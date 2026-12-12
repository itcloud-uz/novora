import { useState, type FormEvent } from 'react'
import type { Attendance, PayMethod, Role, Staff, User } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { ShiftPanel } from './Shift'
import { api, exportCsv, Field, Input, isoDate, Modal, money, Num, RangeFilter, rangeOf, Table, Tabs, useAction, useData, useUi } from '../ui'

const ROLE: Record<Role, string> = { admin: 'Admin', cashier: 'Xodim' }
const POSITIONS = ['Sotuvchi', 'Kassir', 'Qandolatchi', 'Barista', 'Yetkazib beruvchi']
const hours = (minutes: number) => `${Math.floor(minutes / 60)} soat ${minutes % 60} daq`

export function StaffPage({ user }: { user: User }) {
  const [tab, setTab] = useState<'staff' | 'shift'>('staff')
  const [range, setRange] = useState(rangeOf('oy'))
  const [staff] = useData<Staff[]>([], 'staff.list', range.from, range.to)
  const [visits] = useData<Attendance[]>([], 'attendance.list', range.from, range.to)
  const [editing, setEditing] = useState<{ person?: Staff } | null>(null)
  const [resetting, setResetting] = useState<Staff | null>(null)
  const [paying, setPaying] = useState<Staff | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()
  // "Qoldi" faqat to'liq oy tanlanganda ma'noli
  const month = range.preset === 'oy'
  return (
    <section>
      <header className="page">
        <h1>Xodimlar</h1>
        <Tabs value={tab} onChange={setTab} tabs={[['staff', 'Xodimlar'], ['shift', 'Smena']]} />
        {tab === 'staff' && <>
        <RangeFilter value={range} onChange={setRange} />
        <button onClick={() => exportCsv(`xodimlar-${range.from}-${range.to}`,
          ['Ism', 'Lavozim', 'Zakazlar', 'Sotuvlar', 'Savdo', 'Ish kuni', 'Ish soati', 'Oylik', "To'langan", 'Kassa farqi'],
          staff.map((s) => [s.full_name, s.position, s.orders, s.sales, s.revenue, s.days, hours(s.minutes), s.salary, s.paid, -s.shortage]))}>
          Excel'ga chiqarish
        </button>
        <button className="primary" onClick={() => setEditing({})}>+ Xodim qo'shish</button>
        </>}
      </header>
      {tab === 'shift' ? <ShiftPanel user={user} /> : <>
      <Table head={['Ism', 'Lavozim', 'Zakaz / sotuv', 'Savdo', 'Ish kuni / soati', 'Oylik', "To'langan", month ? 'Qoldi' : '', 'Kassa kamomadi', '']}>
        {staff.map((s) => (
          <tr key={s.id} className={s.active ? '' : 'cancelled'}>
            <td>{s.full_name}<small className="muted block">{ROLE[s.role]}{s.role === 'admin' && ` · ${s.login}`}{s.phone && ` · ${s.phone}`}</small>
              {s.role === 'cashier' && !s.has_pin && <span className="badge warn">PIN yo'q</span>}</td>
            <td>{s.position || '—'}</td><td>{s.orders} / {s.sales}</td><td>{fmtMoney(s.revenue)}</td>
            <td>{s.days} kun, {hours(s.minutes)}</td><td>{s.salary ? fmtMoney(s.salary) : '—'}</td><td>{fmtMoney(s.paid)}</td>
            <td>{month && s.salary ? fmtMoney(s.salary - s.paid) : '—'}</td>
            <td className={s.shortage > 0 ? 'neg' : ''}>{s.shortage > 0 ? fmtMoney(s.shortage) : '—'}</td>
            <td className="row-actions">
              <button onClick={() => setPaying(s)}>Pul berish</button>
              <button onClick={() => setEditing({ person: s })}>Tahrirlash</button>
              <button onClick={() => setResetting(s)}>{s.role === 'cashier' ? 'PIN' : 'Parol'}</button>
              {s.id !== user.id && (
                <button onClick={async () => (!s.active || await confirm(`${s.full_name} tizimga kira olmaydigan bo'lsinmi?`))
                  && act(() => api('users.active', s.id, !s.active), s.active ? "O'chirildi" : 'Yoqildi')}>{s.active ? "O'chirish" : 'Yoqish'}</button>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <p className="muted">Xodim Kassaga o'z PIN kodi bilan kiradi: davomat va smena o'zi boshlanadi. Ketayotganda «Ishni tugatish» tugmasini bosadi.</p>
      <h3>Davomat</h3>
      <Table head={['Xodim', 'Keldi', 'Ketdi']} empty="Bu oraliqda yozuv yo'q">
        {visits.map((v) => <tr key={v.id}><td>{v.user_name}</td><td>{v.came_at.slice(0, 16)}</td><td>{v.left_at?.slice(0, 16) ?? '—'}</td></tr>)}
      </Table>
      </>}
      {editing && <StaffForm person={editing.person} self={editing.person?.id === user.id} onClose={() => setEditing(null)} />}
      {resetting && <Password person={resetting} onClose={() => setResetting(null)} />}
      {paying && <Pay person={paying} onClose={() => setPaying(null)} />}
    </section>
  )
}

function Pay({ person, onClose }: { person: Staff; onClose: () => void }) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const [kind, setKind] = useState('Avans')
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api('expenses.add', {
      category: 'oylik', amount: money(amount), method, note: `${person.full_name}: ${kind.toLowerCase()}`,
      expense_date: isoDate(), employee_id: person.id
    }), "To'lov yozildi")
    if (ok) onClose()
  }
  return (
    <Modal title={`${person.full_name}: pul berish`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Turi"><select value={kind} onChange={(e) => setKind(e.target.value)}><option>Avans</option><option>Oylik</option></select></Field>
          <Field label="Summa (so'm)"><Num value={amount} onValue={setAmount} autoFocus required /></Field>
          <Field label="To'lov">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
          </Field>
        </div>
        <p className="muted">Rasxodlarga "Xodimlar oyligi" sifatida yoziladi.</p>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

function StaffForm({ person, self, onClose }: { person?: Staff; self: boolean; onClose: () => void }) {
  const [full_name, setName] = useState(person?.full_name ?? '')
  const [position, setPosition] = useState(person?.position ?? '')
  const [phone, setPhone] = useState(person?.phone ?? '+998 ')
  const [role, setRole] = useState<Role>(person?.role ?? 'cashier')
  const [salary, setSalary] = useState(person?.salary ? String(person.salary) : '')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const { act, busy } = useAction()
  const cashier = role === 'cashier'
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const common = { full_name, position, role, salary: money(salary), phone: phone.trim() === '+998' ? '' : phone }
    const ok = await act(() => person ? api('users.update', person.id, common) : api('users.create', cashier ? { ...common, login: '', password: '', pin } : { ...common, login, password }),
      person ? 'Saqlandi' : "Xodim qo'shildi")
    if (ok) onClose()
  }
  return (
    <Modal title={person ? 'Xodimni tahrirlash' : 'Yangi xodim'} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Ism familiya"><Input value={full_name} onValue={setName} autoFocus required /></Field>
          <Field label="Lavozim">
            <Input value={position} onValue={setPosition} list="positions" />
            <datalist id="positions">{POSITIONS.map((p) => <option key={p} value={p} />)}</datalist>
          </Field>
          <Field label="Telefon"><Input type="tel" value={phone} onValue={setPhone} /></Field>
          <Field label="Oylik (so'm)"><Num value={salary} onValue={setSalary} /></Field>
          <Field label="Huquqi">
            <select value={role} disabled={self} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="cashier">Xodim (Kassa, Zakaz, Qarz)</option><option value="admin">Admin (hamma bo'lim)</option>
            </select>
          </Field>
          {!person && cashier && <Field label="Kassa PIN kodi (4 raqam)"><PinInput value={pin} onValue={setPin} /></Field>}
          {!person && !cashier && <Field label="Login"><Input value={login} onValue={setLogin} required /></Field>}
          {!person && !cashier && <Field label="Parol (kamida 4 belgi)"><Input type="password" value={password} onValue={setPassword} required /></Field>}
        </div>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

function PinInput({ value, onValue, autoFocus }: { value: string; onValue: (v: string) => void; autoFocus?: boolean }) {
  return <Input type="password" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" value={value}
    autoFocus={autoFocus} required onValue={(v) => onValue(v.replace(/\D/g, ''))} />
}

/** Xodimga PIN, Adminga parol qo'yiladi. */
function Password({ person, onClose }: { person: Staff; onClose: () => void }) {
  const [value, setValue] = useState('')
  const { act, busy } = useAction()
  const cashier = person.role === 'cashier'
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api(cashier ? 'users.pin' : 'users.password', person.id, value), cashier ? 'PIN saqlandi' : "Parol o'zgartirildi")
    if (ok) onClose()
  }
  return (
    <Modal title={`${person.full_name}: yangi ${cashier ? 'PIN' : 'parol'}`} onClose={onClose}>
      <form onSubmit={save}>
        {cashier
          ? <Field label="Yangi PIN (4 raqam)"><PinInput value={value} onValue={setValue} autoFocus /></Field>
          : <Field label="Yangi parol"><Input type="password" value={value} onValue={setValue} autoFocus required /></Field>}
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}
