import { useState, type FormEvent } from 'react'
import { CATALOG, type Ingredient, type Movement, type PayMethod, type ShoppingRow } from '../../../shared/types'
import { factor, fmtMoney, fmtQty, INPUT_UNITS, toBase, type InputUnit } from '../../../shared/units'
import { api, exportCsv, Field, Input, Modal, money, Num, num, Table, useAction, useData, useUi } from '../ui'

const OTHER = 'Boshqa'
const bigUnit = (i: Ingredient): InputUnit => INPUT_UNITS[i.unit][0]

export function Stock() {
  const [items] = useData<Ingredient[]>([], 'stock.list')
  const [adding, setAdding] = useState<{ item?: Ingredient } | null>(null)
  const [editing, setEditing] = useState<Ingredient | null>(null)
  const [history, setHistory] = useState<Ingredient | null>(null)
  const [search, setSearch] = useState('')
  const [shopping, setShopping] = useState(false)
  const { act } = useAction()
  const { confirm } = useUi()
  const shown = items.filter((i) => i.name.toLowerCase().includes(search.toLowerCase()))

  return (
    <section>
      <header className="page">
        <h1>Ombor</h1>
        <Input placeholder="Qidirish..." value={search} onValue={setSearch} />
        <button onClick={() => setShopping(true)}>Xarid ro'yxati</button>
        <button onClick={() => exportCsv('ombor', ['Xomashyo', 'Qoldiq', "O'lchov", 'Minimal', 'Qiymati'],
          shown.map((i) => [i.name, i.qty / factor(bigUnit(i)), bigUnit(i), i.min_qty / factor(bigUnit(i)), i.stock_value]))}>Excel'ga chiqarish</button>
        <button className="primary" onClick={() => setAdding({})}>+ Qo'shish</button>
      </header>
      <Table head={['Xomashyo', 'Qoldiq', 'Minimal chegara', "O'rtacha narx", 'Qiymati', 'Oxirgi kirim', '']}
        empty="Ombor bo'sh. «+ Qo'shish» tugmasi bilan xomashyo kiriting.">
        {shown.map((i) => (
          <tr key={i.id} className={i.status === 'out' ? 'bad' : i.status === 'low' ? 'warn' : ''}>
            <td>{i.name}</td>
            <td><b>{fmtQty(i.qty, i.unit)}</b> {i.status === 'out' ? <span className="badge bad">tugagan</span> : i.status === 'low' && <span className="badge warn">kam</span>}</td>
            <td>{fmtQty(i.min_qty, i.unit)}</td>
            <td>{i.qty > 0 ? `${fmtMoney((i.stock_value / i.qty) * factor(bigUnit(i)))} / ${bigUnit(i)}` : '—'}</td>
            <td>{fmtMoney(i.stock_value)}</td>
            <td>{i.last_purchase?.slice(0, 16) ?? '—'}</td>
            <td className="row-actions">
              <button onClick={() => setAdding({ item: i })}>Kirim</button>
              <button onClick={() => setHistory(i)}>Tarix</button>
              <button onClick={() => setEditing(i)}>Tahrirlash</button>
              <button onClick={async () => (await confirm(`"${i.name}" o'chirilsinmi?`)) && act(() => api('stock.archive', i.id), "O'chirildi")}>O'chirish</button>
            </td>
          </tr>
        ))}
      </Table>
      {adding && <PurchaseForm item={adding.item} items={items} onClose={() => setAdding(null)} />}
      {editing && <EditForm item={editing} onClose={() => setEditing(null)} />}
      {history && <History item={history} onClose={() => setHistory(null)} />}
      {shopping && <Shopping onClose={() => setShopping(false)} />}
    </section>
  )
}

function PurchaseForm({ item, items, onClose }: { item?: Ingredient; items: Ingredient[]; onClose: () => void }) {
  const names = [...new Set([...CATALOG, ...items.map((i) => i.name)])]
  const [choice, setChoice] = useState(item?.name ?? names[0])
  const [custom, setCustom] = useState('')
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState<InputUnit>(item ? bigUnit(item) : 'kg')
  const [price, setPrice] = useState('')
  const [priceMode, setPriceMode] = useState<'unit' | 'total'>('unit')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const [min, setMin] = useState('')
  const { act, busy } = useAction()
  const name = choice === OTHER ? custom : choice
  const existing = items.find((i) => i.name.toLowerCase() === name.trim().toLowerCase())
  const units: InputUnit[] = existing ? INPUT_UNITS[existing.unit] : ['kg', 'g', 'litr', 'ml', 'dona']
  const current = units.includes(unit) ? unit : units[0]
  const total = priceMode === 'total' ? money(price) : Math.round((money(price) * toBase(num(qty) || 0, current)) / factor(current))

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api('stock.purchase', {
      name, qty: num(qty), unit: current, price: money(price), priceMode, method, min: min ? num(min) : undefined
    }), 'Kirim saqlandi')
    if (ok) onClose()
  }
  const pickName = (value: string) => {
    setChoice(value)
    const found = items.find((i) => i.name === value)
    setUnit(found ? bigUnit(found) : value === 'tuxum' ? 'dona' : value === 'sut' ? 'litr' : 'kg')
  }

  return (
    <Modal title="Xomashyo kirimi" onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Mahsulot">
          <select value={choice} onChange={(e) => pickName(e.target.value)}>
            {names.map((n) => <option key={n}>{n}</option>)}
            <option>{OTHER}</option>
          </select>
        </Field>
        {choice === OTHER && <Field label="Nomi"><Input value={custom} onValue={setCustom} autoFocus /></Field>}
        <div className="grid2">
          <Field label="Miqdor"><Num value={qty} onValue={setQty} required /></Field>
          <Field label="O'lchov birligi">
            <select value={current} onChange={(e) => setUnit(e.target.value as InputUnit)}>
              {units.map((u) => <option key={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Kirim narxi (so'm)"><Num value={price} onValue={setPrice} required /></Field>
          <Field label="Narx nimaga">
            <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as 'unit' | 'total')}>
              <option value="unit">1 {current} uchun</option>
              <option value="total">Jami miqdor uchun</option>
            </select>
          </Field>
          <Field label="To'lov">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              <option value="naqd">Naqd</option><option value="karta">Karta</option>
            </select>
          </Field>
          <Field label={`Minimal chegara (${current})`}>
            <Num value={min} onValue={setMin} placeholder={existing ? String(existing.min_qty / factor(current)) : '0'} />
          </Field>
        </div>
        <p className="total">Jami: {fmtMoney(total || 0)}</p>
        <p className="muted">Sana va vaqt avtomatik yoziladi.</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>
    </Modal>
  )
}

function EditForm({ item, onClose }: { item: Ingredient; onClose: () => void }) {
  const unit = bigUnit(item)
  const [name, setName] = useState(item.name)
  const [min, setMin] = useState(String(item.min_qty / factor(unit)))
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (await act(() => api('stock.update', item.id, name, toBase(num(min || '0'), unit)), 'Saqlandi')) onClose()
  }
  return (
    <Modal title="Xomashyoni tahrirlash" onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Nomi"><Input value={name} onValue={setName} /></Field>
        <Field label={`Minimal chegara (${unit})`}><Num value={min} onValue={setMin} /></Field>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>
    </Modal>
  )
}

function History({ item, onClose }: { item: Ingredient; onClose: () => void }) {
  const [rows] = useData<Movement[]>([], 'stock.movements', item.id)
  const { act } = useAction()
  const { confirm } = useUi()
  return (
    <Modal title={`${item.name}: harakatlar tarixi`} onClose={onClose} wide>
      <Table head={['Sana va vaqt', 'Amal', 'Miqdor', 'Qiymati', 'Kim', '']}>
        {rows.map((m) => (
          <tr key={m.id}>
            <td>{m.created_at}</td><td>{m.reason}</td>
            <td className={m.qty < 0 ? 'neg' : 'pos'}>{m.qty > 0 ? '+' : ''}{fmtQty(m.qty, item.unit)}</td>
            <td>{fmtMoney(m.value)}</td><td>{m.user_name}</td>
            <td>{m.purchase_id && (
              <button onClick={async () => (await confirm(`${fmtQty(m.qty, item.unit)} kirim bekor qilinsinmi? Qoldiq va pul qaytariladi.`))
                && act(() => api('stock.purchaseCancel', m.purchase_id), 'Kirim bekor qilindi')}>Bekor qilish</button>
            )}</td>
          </tr>
        ))}
      </Table>
    </Modal>
  )
}

function Shopping({ onClose }: { onClose: () => void }) {
  const [rows] = useData<ShoppingRow[]>([], 'shopping.list')
  return (
    <Modal title="Xarid ro'yxati" onClose={onClose} wide>
      <p className="muted">Minimal chegaradan past yoki oxirgi 7 kunlik sarfga yetmaydigan xomashyolar. Narx oxirgi kirimga qarab taxmin qilingan.</p>
      <Table head={['Xomashyo', 'Bor', '7 kunda sarf', 'Olish kerak', 'Taxminiy narx']} empty="Hozircha hech narsa kerak emas">
        {rows.map((r) => (
          <tr key={r.name}>
            <td>{r.name}</td><td>{fmtQty(r.qty, r.unit)}</td><td>{fmtQty(r.used, r.unit)}</td><td><b>{fmtQty(r.buy, r.unit)}</b></td><td>{fmtMoney(r.cost)}</td>
          </tr>
        ))}
      </Table>
      <div className="actions">
        <span className="total">Jami: {fmtMoney(rows.reduce((a, r) => a + r.cost, 0))}</span>
        <button className="primary" disabled={!rows.length} onClick={() => exportCsv('xarid-royxati', ['Xomashyo', 'Olish kerak', 'Taxminiy narx'],
          rows.map((r) => [r.name, fmtQty(r.buy, r.unit), r.cost]))}>Excel'ga chiqarish</button>
      </div>
    </Modal>
  )
}
