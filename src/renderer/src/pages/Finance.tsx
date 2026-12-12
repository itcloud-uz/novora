import { useState, type FormEvent } from 'react'
import type {
  CatalogItem, DebtInput, Expense, ExpenseCategory, Ingredient, Journal, Order, Payment, PayMethod, Sale, Writeoff
} from '../../../shared/types'
import { fmtMoney, fmtQty, fmtSold, INPUT_UNITS, lineTotal, toBase, type InputUnit } from '../../../shared/units'
import { api, exportCsv, Field, Input, isoDate, Modal, money, Num, num, RangeFilter, rangeOf, Table, Tabs, useAction, useData, useUi } from '../ui'
import { DebtList } from './Debts'
import { DebtForm } from './Payment'
import { ReceiptModal } from './Pos'

type Tab = 'journal' | 'sales' | 'orders' | 'expenses' | 'writeoffs' | 'debts'

export function Finance() {
  const [tab, setTab] = useState<Tab>('journal')
  return (
    <section>
      <header className="page">
        <h1>Moliya</h1>
        <Tabs value={tab} onChange={setTab} tabs={[['journal', 'Jurnal'], ['sales', 'Sotuvlar'], ['orders', 'Zakazlar'], ['expenses', 'Rasxodlar'],
          ['writeoffs', 'Hisobdan chiqarish'], ['debts', 'Qarzdorlik']]} />
      </header>
      {tab === 'journal' && <JournalTab />}
      {tab === 'sales' && <SalesTab />}
      {tab === 'orders' && <Orders admin />}
      {tab === 'expenses' && <Expenses />}
      {tab === 'writeoffs' && <Writeoffs />}
      {tab === 'debts' && <DebtList admin />}
    </section>
  )
}

const SOURCE: Record<string, string> = { sotuv: 'Sotuv', qarz: "Qarz to'lovi", avans: 'Avans', xarid: 'Xomashyo xaridi', rasxod: 'Rasxod', qaytarish: 'Qaytarish' }

function JournalTab() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [group, setGroup] = useState<'day' | 'month'>('day')
  const [j] = useData<Journal>({ entries: [], periods: [], income: 0, outcome: 0, balance: 0 }, 'journal.get', range.from, range.to, group)
  return (
    <>
      <div className="toolbar">
        <RangeFilter value={range} onChange={setRange} />
        <button onClick={() => exportCsv(`jurnal-${range.from}-${range.to}`, ['Sana', 'Manba', 'Izoh', "To'lov", 'Kirim', 'Chiqim'],
          j.entries.map((e) => [e.created_at, SOURCE[e.source] ?? e.source, e.note, e.method,
            e.direction === 'kirim' ? e.amount : 0, e.direction === 'chiqim' ? e.amount : 0]))}>Excel'ga chiqarish</button>
      </div>
      <div className="stats">
        <Stat label="Kirim" value={j.income} />
        <Stat label="Chiqim" value={j.outcome} />
        <Stat label="Farq" value={j.income - j.outcome} />
        <Stat label="Kassadagi pul (jami)" value={j.balance} />
      </div>
      <div className="toolbar">
        <Tabs value={group} onChange={setGroup} tabs={[['day', 'Kunlik'], ['month', 'Oylik']]} />
      </div>
      <Table head={[group === 'day' ? 'Kun' : 'Oy', 'Kirim', 'Chiqim', 'Farq']}>
        {j.periods.map((p) => (
          <tr key={p.period}><td>{p.period}</td><td className="pos">{fmtMoney(p.income)}</td><td className="neg">{fmtMoney(p.outcome)}</td><td>{fmtMoney(p.income - p.outcome)}</td></tr>
        ))}
      </Table>
      <h3>Barcha yozuvlar</h3>
      <Table head={['Sana va vaqt', 'Manba', 'Izoh', "To'lov", 'Summa']}>
        {j.entries.map((e) => (
          <tr key={e.id}>
            <td>{e.created_at}</td><td>{SOURCE[e.source] ?? e.source}</td><td>{e.note}</td><td>{e.method}</td>
            <td className={e.direction === 'kirim' ? 'pos' : 'neg'}>{e.direction === 'kirim' ? '+' : '−'}{fmtMoney(e.amount)}</td>
          </tr>
        ))}
      </Table>
    </>
  )
}

function SalesTab() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [sales] = useData<Sale[]>([], 'sales.range', range.from, range.to)
  const [receipt, setReceipt] = useState<number | null>(null)
  const goods = (s: Sale) => s.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')
  const valid = sales.filter((s) => !s.cancelled_at)
  return (
    <>
      <div className="toolbar">
        <RangeFilter value={range} onChange={setRange} />
        <button onClick={() => exportCsv(`sotuvlar-${range.from}-${range.to}`,
          ['Chek', 'Sana', 'Mahsulotlar', 'Chegirma', 'Summa', "To'lov", 'Mijoz', 'Xodim', 'Holati'],
          sales.map((s) => [s.id, s.created_at, goods(s), s.discount, s.total, s.payment, s.customer, s.user_name, s.cancelled_at ? 'bekor' : '']))}>
          Excel'ga chiqarish
        </button>
        <span className="total">{valid.length} ta chek · {fmtMoney(valid.reduce((a, s) => a + s.total, 0))}</span>
      </div>
      <Table head={['№', 'Sana va vaqt', 'Mahsulotlar', 'Summa', "To'lov", 'Xodim', '']} empty="Sotuv yo'q">
        {sales.map((s) => (
          <tr key={s.id} className={s.cancelled_at ? 'cancelled' : ''}>
            <td>{s.id}</td><td>{s.created_at.slice(0, 16)}</td><td>{goods(s)}</td><td>{fmtMoney(s.total)}</td>
            <td>{s.payment}</td><td>{s.user_name}</td><td><button onClick={() => setReceipt(s.id)}>Chek</button></td>
          </tr>
        ))}
      </Table>
      {receipt !== null && <ReceiptModal id={receipt} onClose={() => setReceipt(null)} />}
    </>
  )
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <div className="stat"><span>{label}</span><b className={tone}>{fmtMoney(value)}</b></div>
}

// ---------- Zakazlar ----------

const STATUS: Record<Order['status'], string> = { yangi: 'Yangi', tayyorlanmoqda: 'Tayyorlanmoqda', topshirildi: 'Topshirildi', bekor: 'Bekor qilingan' }

export function Orders({ admin }: { admin: boolean }) {
  const [orders] = useData<Order[]>([], 'orders.list')
  const [adding, setAdding] = useState(false)
  const [delivering, setDelivering] = useState<Order | null>(null)
  const [receipt, setReceipt] = useState<number | null>(null)
  const [photo, setPhoto] = useState<number | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()
  return (
    <>
      <div className="toolbar"><button className="primary" onClick={() => setAdding(true)}>+ Yangi zakaz</button></div>
      <Table head={['№', 'Buyurtmachi', 'Telefon', 'Mahsulotlar', 'Summa', 'Avans', "Tayyor bo'lish", 'Qabul qildi', 'Holati', '']} empty="Zakaz yo'q">
        {orders.map((o) => {
          const active = o.status === 'yangi' || o.status === 'tayyorlanmoqda'
          return (
            <tr key={o.id} className={o.status === 'bekor' ? 'cancelled' : active && o.ready_date < isoDate() ? 'bad' : active && o.ready_date === isoDate() ? 'warn' : ''}>
              <td>{o.id}</td><td>{o.customer_name}</td><td>{o.phone}</td>
              <td>
                {o.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')}
                {o.note && <small className="block pre">{o.note}</small>}
                {o.address && <small className="muted block">Manzil: {o.address}</small>}
                {o.has_photo > 0 && <button className="link" onClick={() => setPhoto(o.id)}>Rasmni ko'rish</button>}
              </td>
              <td>{fmtMoney(o.total)}</td><td>{fmtMoney(o.advance)}</td><td>{o.ready_date} {o.ready_time}</td><td>{o.user_name ?? '—'}</td>
              <td><span className="badge">{STATUS[o.status]}</span></td>
              <td className="row-actions">
                {o.status === 'yangi' && <button onClick={() => act(() => api('orders.start', o.id))}>Tayyorlashni boshlash</button>}
                {active && <button className="primary" onClick={() => setDelivering(o)}>Topshirish</button>}
                {active && admin && <button onClick={async () => (await confirm(`Zakaz №${o.id} bekor qilinsinmi? Avans qaytariladi.`))
                  && act(() => api('orders.cancel', o.id), 'Zakaz bekor qilindi')}>Bekor qilish</button>}
              </td>
            </tr>
          )
        })}
      </Table>
      {adding && <OrderForm onClose={() => setAdding(false)} />}
      {photo !== null && <Photo id={photo} onClose={() => setPhoto(null)} />}
      {delivering && <Deliver order={delivering} onClose={() => setDelivering(null)} onDone={(id) => { setDelivering(null); setReceipt(id) }} />}
      {receipt !== null && <ReceiptModal id={receipt} onClose={() => setReceipt(null)} />}
    </>
  )
}

/** Rasmni 800 px gacha kichraytirib, JPEG matnga aylantiradi. */
async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file)
  const k = Math.min(1, 800 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * k)
  canvas.height = Math.round(image.height * k)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.75)
}

function Photo({ id, onClose }: { id: number; onClose: () => void }) {
  const [src] = useData('', 'orders.photo', id)
  return (
    <Modal title={`Zakaz №${id} rasmi`} onClose={onClose}>
      {src && <img className="photo" src={src} alt="Zakaz namunasi" />}
    </Modal>
  )
}

function OrderForm({ onClose }: { onClose: () => void }) {
  const [catalog] = useData<CatalogItem[]>([], 'pos.catalog')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('+998 ')
  const [ready, setReady] = useState(isoDate())
  const [advance, setAdvance] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const [rows, setRows] = useState<{ id: number; qty: string }[]>([])
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  const [address, setAddress] = useState('')
  const [photo, setPhoto] = useState('')
  const { act, busy } = useAction()
  const { toast } = useUi()
  const product = (id: number) => catalog.find((p) => p.id === id)
  const quantity = (r: { id: number; qty: string }) => toBase(num(r.qty) || 0, product(r.id)?.sale_type === 'vazn' ? 'kg' : 'dona')
  const total = rows.reduce((s, r) => {
    const p = product(r.id)
    return s + (p ? lineTotal(p.price, quantity(r), p.sale_type) : 0)
  }, 0)
  const free = catalog.filter((p) => !rows.some((r) => r.id === p.id))
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api('orders.create', {
      customer_name: name, phone, ready_date: ready, ready_time: time, note, address, photo, advance: money(advance), method,
      lines: rows.map((r) => ({ productId: r.id, qty: quantity(r) }))
    }), 'Zakaz saqlandi')
    if (ok) onClose()
  }
  return (
    <Modal title="Yangi zakaz" onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Buyurtmachi"><Input value={name} onValue={setName} autoFocus required /></Field>
          <Field label="Telefon"><Input type="tel" value={phone} onValue={setPhone} required /></Field>
          <Field label="Tayyor bo'lish sanasi"><input type="date" value={ready} min={isoDate()} onChange={(e) => setReady(e.target.value)} required /></Field>
          <Field label="Olib ketish vaqti"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          <Field label="Yetkazish manzili (kerak bo'lsa)"><Input value={address} onValue={setAddress} /></Field>
          <Field label="Namuna rasmi">
            <input type="file" accept="image/*" onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) shrink(file).then(setPhoto, () => toast("Rasmni o'qib bo'lmadi", 'error'))
              else setPhoto('')
            }} />
          </Field>
        </div>
        {photo && <img className="photo small" src={photo} alt="Tanlangan rasm" />}
        <Field label="Izoh: tortdagi yozuv, o'lcham, bezak">
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <h3>Mahsulotlar</h3>
        {rows.map((r, index) => (
          <div className="recipe-row" key={r.id}>
            <select aria-label="Mahsulot" value={r.id} onChange={(e) => setRows(rows.map((x, i) => (i === index ? { id: Number(e.target.value), qty: x.qty } : x)))}>
              {catalog.filter((p) => p.id === r.id || free.includes(p)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <Num aria-label="Miqdor" value={r.qty} onValue={(qty) => setRows(rows.map((x, i) => (i === index ? { ...x, qty } : x)))} required />
            <span>{product(r.id)?.sale_type === 'vazn' ? 'kg' : 'dona'}</span>
            <span />
            <button type="button" className="icon" aria-label="Olib tashlash" onClick={() => setRows(rows.filter((_, i) => i !== index))}>✕</button>
          </div>
        ))}
        <button type="button" disabled={!free.length} onClick={() => setRows([...rows, { id: free[0].id, qty: '1' }])}>+ Mahsulot qo'shish</button>
        <div className="grid2">
          <Field label="Avans (so'm)"><Num value={advance} onValue={setAdvance} placeholder="0" /></Field>
          <Field label="Avans to'lovi">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
          </Field>
        </div>
        <p className="total">Summa: {fmtMoney(total)} · Qoladi: {fmtMoney(total - money(advance))}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy || !rows.length}>Saqlash</button>
        </div>
      </form>
    </Modal>
  )
}

function Deliver({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (saleId: number) => void }) {
  const [credit, setCredit] = useState(false)
  const { act, busy } = useAction()
  const due = order.total - order.advance
  const deliver = async (payment: Payment, debt?: DebtInput) => {
    let id = 0
    if (await act(async () => { id = await api<number>('orders.deliver', order.id, payment, debt) }, 'Zakaz topshirildi')) onDone(id)
  }
  if (credit) {
    return <DebtForm total={order.total} prepaid={order.advance} busy={busy} defaults={{ name: order.customer_name, phone: order.phone }}
      goods={order.items.map((i) => `${i.name} — ${fmtSold(i.qty, i.sale_type)}`)} onClose={() => setCredit(false)} onSubmit={(d) => deliver('nasiya', d)} />
  }
  return (
    <Modal title={`Zakaz №${order.id} ni topshirish`} onClose={onClose}>
      <p>{order.customer_name} · {order.phone}</p>
      <p>Summa: {fmtMoney(order.total)} · Avans: {fmtMoney(order.advance)}</p>
      <p className="total">Olinishi kerak: {fmtMoney(due)}</p>
      <p className="muted">Mahsulot qoldiqdan ayiriladi va savdoga yoziladi.</p>
      <div className="pay">
        <button className="primary big" disabled={busy} onClick={() => deliver('naqd')}>Naqd</button>
        <button className="primary big" disabled={busy} onClick={() => deliver('karta')}>Karta</button>
        <button className="big" disabled={busy || due <= 0} onClick={() => setCredit(true)}>Nasiya</button>
      </div>
    </Modal>
  )
}

// ---------- Rasxodlar ----------

const CATEGORY: Record<ExpenseCategory, string> = { oylik: 'Xodimlar oyligi', ijara: 'Ijara', kommunal: 'Kommunal', boshqa: 'Boshqa xarajat' }

function Expenses() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [rows] = useData<Expense[]>([], 'expenses.list', range.from, range.to)
  const [category, setCategory] = useState<ExpenseCategory>('oylik')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(isoDate())
  const { act, busy } = useAction()
  const { confirm } = useUi()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api('expenses.add', { category, amount: money(amount), method, note, expense_date: date }), 'Rasxod saqlandi')
    if (ok) { setAmount(''); setNote('') }
  }
  return (
    <>
      <form className="inline-form" onSubmit={save}>
        <Field label="Turi">
          <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {Object.entries(CATEGORY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field label="Summa (so'm)"><Num value={amount} onValue={setAmount} required /></Field>
        <Field label="To'lov">
          <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
        </Field>
        <Field label="Sana"><input type="date" value={date} max={isoDate()} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label="Izoh"><Input value={note} onValue={setNote} /></Field>
        <button className="primary" disabled={busy}>Qo'shish</button>
      </form>
      <div className="toolbar">
        <RangeFilter value={range} onChange={setRange} />
        <span className="total">Jami: {fmtMoney(rows.filter((r) => !r.cancelled_at).reduce((s, r) => s + r.amount, 0))}</span>
      </div>
      <Table head={['Sana', 'Turi', 'Summa', "To'lov", 'Izoh', 'Kim', '']}>
        {rows.map((r) => (
          <tr key={r.id} className={r.cancelled_at ? 'cancelled' : ''}>
            <td>{r.expense_date}</td><td>{CATEGORY[r.category]}</td><td>{fmtMoney(r.amount)}</td><td>{r.method}</td><td>{r.note}</td><td>{r.user_name}</td>
            <td>{r.cancelled_at ? <span className="badge">bekor qilingan</span>
              : <button onClick={async () => (await confirm(`${CATEGORY[r.category]}: ${fmtMoney(r.amount)} bekor qilinsinmi?`))
                && act(() => api('expenses.cancel', r.id), 'Bekor qilindi')}>Bekor qilish</button>}</td>
          </tr>
        ))}
      </Table>
    </>
  )
}

// ---------- Hisobdan chiqarish ----------

const REASON: Record<string, string> = { ortiqcha: 'Ortiqcha ishlatilgan', yaroqsiz: "Yaroqsiz bo'lgan", sotilmadi: 'Sotilmay qolgan' }

function Writeoffs() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [rows] = useData<Writeoff[]>([], 'writeoffs.list', range.from, range.to)
  const [ingredients] = useData<Ingredient[]>([], 'stock.list')
  const [catalog] = useData<CatalogItem[]>([], 'pos.catalog')
  const [kind, setKind] = useState<'xomashyo' | 'tayyor'>('xomashyo')
  const [id, setId] = useState(0)
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState<InputUnit>('kg')
  const [reason, setReason] = useState('yaroqsiz')
  const { act, busy } = useAction()
  const { confirm } = useUi()

  const options = kind === 'xomashyo'
    ? ingredients.filter((i) => i.qty > 0).map((i) => ({ id: i.id, label: `${i.name} (bor ${fmtQty(i.qty, i.unit)})`, units: INPUT_UNITS[i.unit], name: i.name }))
    : catalog.filter((p) => p.stock > 0).map((p) => ({
      id: p.id, label: `${p.name} (bor ${fmtSold(p.stock, p.sale_type)})`,
      units: INPUT_UNITS[p.sale_type === 'vazn' ? 'g' : 'dona'], name: p.name
    }))
  const selected = options.find((o) => o.id === id) ?? options[0]
  const current = selected?.units.includes(unit) ? unit : selected?.units[0] ?? 'kg'

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!(await confirm(`${selected!.name}: ${qty} ${current} hisobdan chiqarilsinmi?`))) return
    if (await act(() => api('writeoffs.add', { kind, id: selected!.id, qty: toBase(num(qty), current), reason }), 'Hisobdan chiqarildi')) setQty('')
  }
  return (
    <>
      <form className="inline-form" onSubmit={save}>
        <Field label="Nima">
          <select value={kind} onChange={(e) => { setKind(e.target.value as 'xomashyo' | 'tayyor'); setId(0) }}>
            <option value="xomashyo">Xomashyo</option><option value="tayyor">Tayyor mahsulot</option>
          </select>
        </Field>
        <Field label="Nomi">
          <select value={selected?.id ?? ''} onChange={(e) => setId(Number(e.target.value))}>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Miqdor"><Num value={qty} onValue={setQty} required /></Field>
        <Field label="Birlik">
          <select value={current} onChange={(e) => setUnit(e.target.value as InputUnit)}>{selected?.units.map((u) => <option key={u}>{u}</option>)}</select>
        </Field>
        <Field label="Sababi">
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {Object.entries(REASON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <button className="primary" disabled={busy || !selected}>Hisobdan chiqarish</button>
      </form>
      <div className="toolbar">
        <RangeFilter value={range} onChange={setRange} />
        <span className="total">Jami zarar: {fmtMoney(rows.reduce((s, r) => s + (r.cancelled_at ? 0 : r.value), 0))}</span>
      </div>
      <Table head={['Sana va vaqt', 'Turi', 'Nomi', 'Miqdor', 'Qiymati', 'Sababi', 'Kim', '']}>
        {rows.map((w) => (
          <tr key={w.id} className={w.cancelled_at ? 'cancelled' : ''}>
            <td>{w.created_at}</td><td>{w.kind === 'tayyor' ? 'Tayyor mahsulot' : 'Xomashyo'}</td><td>{w.name}</td>
            <td>{fmtQty(w.qty, w.unit)}</td><td>{fmtMoney(w.value)}</td><td>{REASON[w.reason]}</td><td>{w.user_name}</td>
            <td>{w.cancelled_at ? <span className="badge">bekor qilingan</span> : (
              <button onClick={async () => (await confirm(`${w.name}: ${fmtQty(w.qty, w.unit)} hisobdan chiqarish bekor qilinsinmi? Qoldiqqa qaytadi.`))
                && act(() => api('writeoffs.cancel', w.id), 'Bekor qilindi')}>Bekor qilish</button>
            )}</td>
          </tr>
        ))}
      </Table>
    </>
  )
}
