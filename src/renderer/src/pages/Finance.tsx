import { useState, type FormEvent } from 'react'
import type { CancelledOrder,
  CatalogItem, DebtInput, Expense, ExpenseCategory, Order, Payment, PayMethod, Sale
} from '../../../shared/types'
import { fmtMoney, fmtSold, lineTotal, toBase } from '../../../shared/units'
import { api, exportCsv, Field, Input, isoDate, Modal, money, Num, num, rangeOf, useAction, useData, useUi } from '../ui'
import { CashFlow } from './CashFlow'
import { Debtors } from './Debtors'
import { DebtForm } from './Payment'
import { Deliver } from './OrderPay'
import { Payroll } from './Payroll'
import { ReceiptModal } from './Pos'
import { Cashiers } from './Shift'
import { Days, Panel, PeriodSelect, Row } from './Panel'

type Tab = 'cash' | 'cashiers' | 'orders' | 'expenses' | 'debts' | 'payroll'

/** Moliya bo'limlari: nomi va chiziqli ikonkasi (SVG yo'li). */
const SECTIONS: [Tab, string, string][] = [
  ['cash', 'Kassa', 'M3 7h16a1 1 0 0 1 1 1v11H4a1 1 0 0 1-1-1zM3 7l2-3h12v3M16 13h2'],
  ['cashiers', 'Kassirlar', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6'],
  ['payroll', 'Ish haqi', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2'],
  ['orders', 'Zakazlar', 'M4 21h16M5 21v-8h14v8M5 16c2 2 3-2 5 0s3 2 4 0 3 2 5 0M12 13V9M12 6V4'],
  ['expenses', 'Rasxodlar', 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h.5M17.5 12h.5'],
  ['debts', 'Qarzdorlik', 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 15c2.500.800 4 2.500 4 5']
]

const KIND = { zal: '', yetkazish: 'Yetkazish' }
export function Finance({ startDebts }: { startDebts?: boolean }) {
  const [tab, setTab] = useState<Tab>(startDebts ? 'debts' : 'cash')
  return (
    <section>
      <header className="page">
        <h1>Moliya</h1>
      </header>
      <div className="sections">
        {SECTIONS.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
            {label}
          </button>
        ))}
      </div>
      {tab === 'cash' && <CashFlow />}
      {tab === 'cashiers' && <Cashiers />}
      {tab === 'payroll' && <Payroll />}
      {tab === 'orders' && <Orders admin />}
      {tab === 'expenses' && <Expenses />}
      {tab === 'debts' && <Debtors />}
    </section>
  )
}

export function Sales() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [pay, setPay] = useState('hammasi')
  const [all] = useData<Sale[]>([], 'sales.range', range.from, range.to)
  const [dropped] = useData<CancelledOrder[]>([], 'sales.cancelledOrders', range.from, range.to)
  const [receipt, setReceipt] = useState<number | null>(null)
  const sales = all.filter((s) => pay === 'hammasi' || s.payment === pay)
  const goods = (s: Sale) => s.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')
  const sum = (list: Sale[]) => list.filter((s) => !s.cancelled_at).reduce((a, s) => a + s.total, 0)
  const count = sales.filter((s) => !s.cancelled_at).length
  // Atmen qilingan buyurtmalar ham ro'yxatda turadi (savdoga qo'shilmaydi); to'lov turi bo'yicha filtrda ko'rsatilmaydi
  const cancelled = pay === 'hammasi' ? dropped : []
  const rows = [
    ...sales.map((s) => ({ time: s.created_at, sale: s as Sale | null, order: null as CancelledOrder | null })),
    ...cancelled.map((o) => ({ time: o.at, sale: null as Sale | null, order: o as CancelledOrder | null }))
  ].sort((a, b) => b.time.localeCompare(a.time))
  const orderGoods = (o: CancelledOrder) => o.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')
  return (
    <section>
      <Panel title="Sotuvlar" empty={!rows.length && "Bu davrda sotuv yo'q."}
        stats={[['Savdo', fmtMoney(sum(sales))], ['Cheklar', `${count} ta`], ["O'rtacha chek", fmtMoney(count ? sum(sales) / count : 0)]]}
        tools={<>
          <select aria-label="To'lov" value={pay} onChange={(e) => setPay(e.target.value)}>
            <option value="hammasi">Barcha to'lov</option><option value="naqd">Naqd</option><option value="karta">Karta</option>
            <option value="nasiya">Nasiya</option><option value="aralash">Aralash</option>
          </select>
          <PeriodSelect value={range} onChange={setRange} />
          <button onClick={() => exportCsv(`sotuvlar-${range.from}-${range.to}`,
            ['Chek', 'Sana', 'Mahsulotlar', 'Chegirma', 'Summa', "To'lov", 'Turi', 'Telefon', 'Manzil', 'Yetkazish haqi', 'Mijoz', 'Xodim', 'Holati'],
            sales.map((s) => [s.id, s.created_at, goods(s), s.discount, s.total, s.payment, KIND[s.kind], s.phone, s.address, s.delivery_fee, s.customer, s.user_name, s.cancelled_at ? 'bekor' : ''])
              .concat(cancelled.map((o) => [`Buyurtma ${o.id}`, o.at, orderGoods(o), 0, o.total, '', '', '', '', 0, o.customer_name, o.user_name, 'atmen'])))}>Excel</button>
        </>}>
        <Days rows={rows} date={(r) => r.time} total={(list) => fmtMoney(sum(list.flatMap((r) => r.sale ? [r.sale] : [])))} render={({ sale: s, order: o }) => o ? (
          <Row key={`z${o.id}`} icon="№" dim
            title={<>Buyurtma №{o.id} <span>— {orderGoods(o)}</span></>}
            sub={[o.at.slice(11, 16), 'buyurtma atmen', o.customer_name, o.user_name].filter(Boolean).join(' · ')}
            amount={<b>{fmtMoney(o.total)}</b>} />
        ) : s && (
          <Row key={s.id} icon="№" dim={!!s.cancelled_at}
            title={<>Chek №{s.id} <span>— {goods(s)}</span></>}
            sub={[s.created_at.slice(11, 16), s.payment, s.kind !== 'zal' && [KIND[s.kind], s.phone, s.address].filter(Boolean).join(', '), s.customer, s.user_name, s.cancelled_at && 'bekor qilingan'].filter(Boolean).join(' · ')}
            actions={<button onClick={() => setReceipt(s.id)}>Chek</button>}
            amount={<b>{fmtMoney(s.total)}</b>} note={s.discount > 0 && `chegirma: ${fmtMoney(s.discount)}`} />
        )} />
      </Panel>
      {receipt !== null && <ReceiptModal id={receipt} onClose={() => setReceipt(null)} />}
    </section>
  )
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <div className="stat"><span>{label}</span><b className={tone}>{fmtMoney(value)}</b></div>
}

// ---------- Zakazlar ----------

const STATUS: Record<Order['status'], string> = { yangi: 'Yangi', tayyorlanmoqda: 'Tayyorlanmoqda', tayyor: 'Tayyor', topshirildi: 'Topshirildi', bekor: 'Bekor qilingan' }

export function Orders({ admin }: { admin: boolean }) {
  const [orders] = useData<Order[]>([], 'orders.list')
  const [status, setStatus] = useState<'faol' | 'hammasi' | Order['status']>('hammasi')
  const [adding, setAdding] = useState(false)
  const [delivering, setDelivering] = useState<Order | null>(null)
  const [receipt, setReceipt] = useState<number | null>(null)
  const [photo, setPhoto] = useState<number | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()
  const isActive = (o: Order) => o.status === 'yangi' || o.status === 'tayyorlanmoqda' || o.status === 'tayyor'
  const shown = orders.filter((o) => status === 'hammasi' || (status === 'faol' ? isActive(o) : o.status === status))
  const active = orders.filter(isActive)
  return (
    <>
      <Panel title="Zakazlar" empty={!shown.length && "Zakaz yo'q."}
        stats={[['Faol zakazlar', `${active.length} ta`], ['Faol zakazlar summasi', fmtMoney(active.reduce((a, o) => a + o.total, 0))],
          ['Olinishi kerak', fmtMoney(active.reduce((a, o) => a + o.total - o.advance, 0))]]}
        tools={<>
          <select aria-label="Holati" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="hammasi">Barcha zakaz</option><option value="faol">Faol</option>
            {Object.entries(STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button className="primary" onClick={() => setAdding(true)}>+ Yangi zakaz</button>
        </>}>
        <Days rows={shown} date={(o) => o.ready_date} render={(o) => (
          <Row key={o.id} icon="№" dim={o.status === 'bekor'} tone={isActive(o) && o.ready_date < isoDate() ? 'chiqim' : 'info'}
            title={<>№{o.id} {o.customer_name} <span>— {o.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')}</span></>}
            sub={<>
              {[o.ready_time, o.phone, o.user_name].filter(Boolean).join(' · ')} <span className="badge">{STATUS[o.status]}</span>
              {o.has_photo > 0 && <button className="link" onClick={() => setPhoto(o.id)}>rasm</button>}
              {o.note && <span className="block pre">{o.note}</span>}
              {o.address && <span className="block">Manzil: {o.address}</span>}
            </>}
            actions={isActive(o) && <>
              {o.status === 'yangi' && <button onClick={() => act(() => api('orders.start', o.id))}>Tayyorlashni boshlash</button>}
              <button className="primary" onClick={() => setDelivering(o)}>Topshirish</button>
              {admin && <button onClick={async () => (await confirm(`Zakaz №${o.id} bekor qilinsinmi? Avans qaytariladi.`))
                && act(() => api('orders.cancel', o.id), 'Zakaz bekor qilindi')}>Bekor qilish</button>}
            </>}
            amount={<b>{fmtMoney(o.total)}</b>} note={`avans: ${fmtMoney(o.advance)}`} />
        )} />
      </Panel>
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

// ---------- Rasxodlar ----------

const CATEGORY: Record<ExpenseCategory, string> = { oylik: 'Xodimlar oyligi', ijara: 'Ijara', kommunal: 'Kommunal', boshqa: 'Boshqa xarajat' }

function Expenses() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [filter, setFilter] = useState<'hammasi' | ExpenseCategory>('hammasi')
  const [all] = useData<Expense[]>([], 'expenses.list', range.from, range.to)
  const [adding, setAdding] = useState(false)
  const { act } = useAction()
  const { confirm } = useUi()
  const rows = all.filter((r) => filter === 'hammasi' || r.category === filter)
  const valid = rows.filter((r) => !r.cancelled_at)
  const sum = (list: Expense[]) => list.filter((r) => !r.cancelled_at).reduce((s, r) => s + r.amount, 0)
  return (
    <>
      <Panel title="Rasxodlar" empty={!rows.length && "Bu davrda rasxod yo'q."}
        stats={[['Jami rasxod', fmtMoney(sum(rows)), 'neg'], ['Yozuvlar', `${valid.length} ta`], ['Eng katta', fmtMoney(Math.max(0, ...valid.map((r) => r.amount)))]]}
        tools={<>
          <select aria-label="Turi" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="hammasi">Barcha tur</option>
            {Object.entries(CATEGORY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <PeriodSelect value={range} onChange={setRange} />
          <button onClick={() => exportCsv(`rasxodlar-${range.from}-${range.to}`, ['Sana', 'Turi', 'Summa', "To'lov", 'Izoh', 'Kim', 'Holati'],
            rows.map((r) => [r.expense_date, CATEGORY[r.category], r.amount, r.method, r.note, r.user_name, r.cancelled_at ? 'bekor' : '']))}>Excel</button>
          <button className="primary" onClick={() => setAdding(true)}>+ Rasxod</button>
        </>}>
        <Days rows={rows} date={(r) => r.expense_date} total={(list) => <em className="neg">−{fmtMoney(sum(list))}</em>} render={(r) => (
          <Row key={r.id} icon="↑" tone="chiqim" dim={!!r.cancelled_at}
            title={<>{CATEGORY[r.category]}{r.note && <span> — {r.note}</span>}</>}
            sub={[r.method, r.user_name, r.cancelled_at && 'bekor qilingan'].filter(Boolean).join(' · ')}
            actions={!r.cancelled_at && <button onClick={async () => (await confirm(`${CATEGORY[r.category]}: ${fmtMoney(r.amount)} bekor qilinsinmi?`))
              && act(() => api('expenses.cancel', r.id), 'Bekor qilindi')}>Bekor qilish</button>}
            amount={<b className="neg">−{fmtMoney(r.amount)}</b>} />
        )} />
      </Panel>
      {adding && <ExpenseForm onClose={() => setAdding(false)} />}
    </>
  )
}

function ExpenseForm({ onClose }: { onClose: () => void }) {
  const [category, setCategory] = useState<ExpenseCategory>('oylik')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(isoDate())
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (await act(() => api('expenses.add', { category, amount: money(amount), method, note, expense_date: date }), 'Rasxod saqlandi')) onClose()
  }
  return (
    <Modal title="Yangi rasxod" onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Turi">
            <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
              {Object.entries(CATEGORY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </Field>
          <Field label="Summa (so'm)"><Num value={amount} onValue={setAmount} required autoFocus /></Field>
          <Field label="To'lov">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
          </Field>
          <Field label="Sana"><input type="date" value={date} max={isoDate()} onChange={(e) => setDate(e.target.value)} required /></Field>
        </div>
        <Field label="Izoh"><Input value={note} onValue={setNote} /></Field>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Qo'shish</button></div>
      </form>
    </Modal>
  )
}
