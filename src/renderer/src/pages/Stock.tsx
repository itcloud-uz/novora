import { useState, type FormEvent } from 'react'
import { CATALOG, type Ingredient, type LastPurchase, type Movement, type PayMethod, type PurchaseRow, type ShoppingRow, type Supplier } from '../../../shared/types'
import { factor, fmtMoney, fmtQty, INPUT_UNITS, toBase, type InputUnit } from '../../../shared/units'
import { api, exportCsv, Field, Input, Modal, money, Num, num, rangeOf, Table, Tabs, useAction, useData, useUi } from '../ui'
import { Days, Panel, PeriodSelect, Row } from './Panel'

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
        <button onClick={() => setShopping(true)}>Xaridlar</button>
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
  const [method, setMethod] = useState<PayMethod | 'nasiya'>('naqd')
  const [suppliers] = useData<Supplier[]>([], 'suppliers.list')
  const [supplier, setSupplier] = useState(0)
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
      name, qty: num(qty), unit: current, price: money(price), priceMode, method, min: min ? num(min) : undefined,
      supplier_id: supplier || null
    }), 'Kirim saqlandi')
    if (ok) onClose()
  }
  const pickName = (value: string) => {
    setChoice(value)
    const found = items.find((i) => i.name === value)
    setUnit(found ? bigUnit(found) : value === 'tuxum' ? 'dona' : value === 'sut' ? 'litr' : 'kg')
  }

  // Ta'minotchi kiritilmagan bo'lsa, maydon ko'rinmaydi. Nasiya faqat ta'minotchi tanlanganda
  const supplierField = suppliers.length > 0 && (
    <Field label="Ta'minotchi">
      <select value={supplier} onChange={(e) => {
        setSupplier(Number(e.target.value))
        if (!Number(e.target.value) && method === 'nasiya') setMethod('naqd')
      }}>
        <option value={0}>—</option>
        {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </Field>
  )
  const methodField = (
    <Field label="To'lov">
      <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod | 'nasiya')}>
        <option value="naqd">Naqd</option><option value="karta">Karta</option>
        {supplier > 0 && <option value="nasiya">Nasiya (keyin to'lanadi)</option>}
      </select>
    </Field>
  )

  const actions = (
    <>
      <p className="total">Jami: {fmtMoney(total || 0)}</p>
      <div className="actions">
        <button type="button" onClick={onClose}>Bekor</button>
        <button className="primary" disabled={busy}>Saqlash</button>
      </div>
    </>
  )

  // Ombordagi mahsulotga kirim: faqat miqdor va narx (1 birlik uchun, naqd)
  if (item) return (
    <Modal title={`${item.name}: kirim`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label={`Miqdor (${current})`}><Num value={qty} onValue={setQty} required autoFocus /></Field>
          <Field label={`1 ${current} narxi (so'm)`}><Num value={price} onValue={setPrice} required /></Field>
          {supplierField}
          {supplier > 0 && methodField}
        </div>
        {actions}
      </form>
    </Modal>
  )

  return (
    <Modal title="Xomashyo kirimi" onClose={onClose}>
      <form onSubmit={save}>
        {/* «Boshqa» tanlansa, ro'yxat o'rnida nom yoziladi */}
        <Field label="Mahsulot">
          {choice === OTHER ? (
            <span className="name-input">
              <Input placeholder="Mahsulot nomini yozing" value={custom} onValue={setCustom} autoFocus required />
              <button type="button" className="icon" aria-label="Ro'yxatga qaytish" title="Ro'yxatga qaytish"
                onClick={() => { setCustom(''); pickName(names[0]) }}>✕</button>
            </span>
          ) : (
            <select value={choice} onChange={(e) => pickName(e.target.value)}>
              {names.map((n) => <option key={n}>{n}</option>)}
              <option>{OTHER}</option>
            </select>
          )}
        </Field>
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
          {supplierField}
          {methodField}
          <Field label={`Minimal chegara (${current})`}>
            <Num value={min} onValue={setMin} placeholder={existing ? String(existing.min_qty / factor(current)) : '0'} />
          </Field>
        </div>
        <p className="muted">Sana va vaqt avtomatik yoziladi.</p>
        {actions}
      </form>
    </Modal>
  )
}

/** Kirim oynasi kabi to'liq tahrirlash: nom, minimal chegara va oxirgi kirimning hamma maydoni. */
function EditForm({ item, onClose }: { item: Ingredient; onClose: () => void }) {
  const [last] = useData<LastPurchase | null | undefined>(undefined, 'stock.lastPurchase', item.id)
  if (last === undefined) return null
  return <EditFields item={item} last={last} onClose={onClose} />
}

function EditFields({ item, last, onClose }: { item: Ingredient; last: LastPurchase | null; onClose: () => void }) {
  const big = bigUnit(item)
  const [first] = useState(() => {
    if (!last) return { qty: '', unit: big, price: '', priceMode: 'unit' as const, supplier: 0, method: 'naqd' as const }
    const perUnit = Math.round((last.total_cost * factor(big)) / last.qty)
    // 1 birlik narxi jami summaga aniq tushmasa, jami summa ko'rsatiladi (yaxlitlash pulni siljitmasin)
    const exact = Math.round((perUnit * last.qty) / factor(big)) === last.total_cost
    return {
      qty: String(last.qty / factor(big)), unit: big, price: String(exact ? perUnit : last.total_cost),
      priceMode: (exact ? 'unit' : 'total') as 'unit' | 'total', supplier: last.supplier_id ?? 0, method: last.method
    }
  })
  const [name, setName] = useState(item.name)
  const [min, setMin] = useState(String(item.min_qty / factor(big)))
  const [qty, setQty] = useState(first.qty)
  const [unit, setUnit] = useState<InputUnit>(first.unit)
  const [price, setPrice] = useState(first.price)
  const [priceMode, setPriceMode] = useState<'unit' | 'total'>(first.priceMode)
  const [supplier, setSupplier] = useState(first.supplier)
  const [method, setMethod] = useState<PayMethod | 'nasiya'>(first.method)
  const [suppliers] = useData<Supplier[]>([], 'suppliers.list')
  const { act, busy } = useAction()
  const total = priceMode === 'total' ? money(price) : Math.round((money(price) * toBase(num(qty) || 0, unit)) / factor(unit))

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const changed = qty !== first.qty || unit !== first.unit || price !== first.price || priceMode !== first.priceMode
      || supplier !== first.supplier || method !== first.method
    const ok = await act(async () => {
      if (last && changed) {
        await api('stock.purchaseUpdate', last.id, num(qty), unit, money(price), { priceMode, supplier_id: supplier || null, method })
      }
      await api('stock.update', item.id, name, toBase(num(min || '0'), big))
    }, 'Saqlandi')
    if (ok) onClose()
  }

  return (
    <Modal title="Xomashyoni tahrirlash" onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Mahsulot"><Input value={name} onValue={setName} required /></Field>
        <div className="grid2">
          {last && (
            <>
              <Field label="Miqdor"><Num value={qty} onValue={setQty} required /></Field>
              <Field label="O'lchov birligi">
                <select value={unit} onChange={(e) => setUnit(e.target.value as InputUnit)}>
                  {INPUT_UNITS[item.unit].map((u) => <option key={u}>{u}</option>)}
                </select>
              </Field>
              <Field label="Kirim narxi (so'm)"><Num value={price} onValue={setPrice} required /></Field>
              <Field label="Narx nimaga">
                <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as 'unit' | 'total')}>
                  <option value="unit">1 {unit} uchun</option>
                  <option value="total">Jami miqdor uchun</option>
                </select>
              </Field>
              <Field label="Ta'minotchi">
                <select value={supplier} onChange={(e) => {
                  setSupplier(Number(e.target.value))
                  if (!Number(e.target.value) && method === 'nasiya') setMethod('naqd')
                }}>
                  <option value={0}>—</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="To'lov">
                <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod | 'nasiya')}>
                  <option value="naqd">Naqd</option><option value="karta">Karta</option>
                  {supplier > 0 && <option value="nasiya">Nasiya (keyin to'lanadi)</option>}
                </select>
              </Field>
            </>
          )}
          <Field label={`Minimal chegara (${big})`}><Num value={min} onValue={setMin} /></Field>
        </div>
        {last
          ? <p className="muted">Oxirgi kirim: {last.created_at.slice(0, 16)}. Oldingi kirimlar «Tarix»da tahrirlanadi.</p>
          : <p className="muted">Bu xomashyoda kirim yozuvi yo'q.</p>}
        {last && <p className="total">Jami: {fmtMoney(total || 0)}</p>}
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
  const [fixing, setFixing] = useState<Movement | null>(null)
  if (fixing) return <PurchaseEdit item={item} row={fixing} onClose={() => setFixing(null)} />
  return (
    <Modal title={`${item.name}: harakatlar tarixi`} onClose={onClose} wide>
      <Table head={['Sana va vaqt', 'Amal', 'Miqdor', 'Qiymati', 'Kim', '']}>
        {rows.map((m) => (
          <tr key={m.id}>
            <td>{m.created_at}</td><td>{m.reason}</td>
            <td className={m.qty < 0 ? 'neg' : 'pos'}>{m.qty > 0 ? '+' : ''}{fmtQty(m.qty, item.unit)}</td>
            <td>{fmtMoney(m.value)}</td><td>{m.user_name}</td>
            <td className="row-actions">{m.purchase_id && (<>
              <button onClick={() => setFixing(m)}>Tahrirlash</button>
              <button onClick={async () => (await confirm(`${fmtQty(m.qty, item.unit)} kirim bekor qilinsinmi? Qoldiq va pul qaytariladi.`))
                && act(() => api('stock.purchaseCancel', m.purchase_id), 'Kirim bekor qilindi')}>Bekor qilish</button>
            </>)}</td>
          </tr>
        ))}
      </Table>
    </Modal>
  )
}

function PurchaseEdit({ item, row, onClose }: { item: Ingredient; row: Movement; onClose: () => void }) {
  const unit = bigUnit(item)
  const first = { qty: String(row.qty / factor(unit)), price: String(Math.round((row.value * factor(unit)) / row.qty)) }
  const [qty, setQty] = useState(first.qty)
  const [price, setPrice] = useState(first.price)
  const { act, busy } = useAction()
  const total = Math.round((money(price) * toBase(num(qty) || 0, unit)) / factor(unit))
  const save = async (e: FormEvent) => {
    e.preventDefault()
    // O'zgarmagan bo'lsa saqlanmaydi: yaxlitlash jami summani siljitmasin
    if (qty === first.qty && price === first.price) return onClose()
    if (await act(() => api('stock.purchaseUpdate', row.purchase_id, num(qty), unit, money(price)), 'Kirim tuzatildi')) onClose()
  }
  return (
    <Modal title={`${item.name}: kirimni tahrirlash`} onClose={onClose}>
      <form onSubmit={save}>
        <p className="muted">{row.created_at}</p>
        <div className="grid2">
          <Field label={`Miqdor (${unit})`}><Num value={qty} onValue={setQty} required autoFocus /></Field>
          <Field label={`1 ${unit} narxi (so'm)`}><Num value={price} onValue={setPrice} required /></Field>
        </div>
        <p className="total">Jami: {fmtMoney(total || 0)}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>
    </Modal>
  )
}

/** Xaridlar oynasi: nima olingani (ketma-ketlikda) va nima olish kerakligi. */
function Shopping({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'tarix' | 'kerak'>('tarix')
  return (
    <Modal title="Xaridlar" onClose={onClose} wide>
      <div className="toolbar"><Tabs value={tab} onChange={setTab} tabs={[['tarix', 'Xaridlar tarixi'], ['kerak', 'Olish kerak']]} /></div>
      {tab === 'tarix' ? <Bought /> : <ToBuy />}
    </Modal>
  )
}

const PAID: Record<string, string> = { naqd: 'Naqd', karta: 'Karta', nasiya: 'Nasiya' }

function Bought() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [rows] = useData<PurchaseRow[]>([], 'stock.purchases', range.from, range.to)
  const sum = (list: PurchaseRow[]) => list.reduce((a, r) => a + (r.cancelled_at ? 0 : r.total_cost), 0)
  return (
    <Panel title={`Jami: ${fmtMoney(sum(rows))}`} empty={!rows.length && "Bu davrda xarid yo'q."}
      tools={<>
        <PeriodSelect value={range} onChange={setRange} />
        <button onClick={() => exportCsv(`xaridlar-${range.from}-${range.to}`,
          ['Sana va vaqt', 'Xomashyo', 'Miqdor', 'Summa', "To'lov", "Ta'minotchi", 'Kim', 'Holati'],
          rows.map((r) => [r.created_at, r.name, fmtQty(r.qty, r.unit), r.total_cost, PAID[r.method] ?? r.method, r.supplier_name, r.user_name, r.cancelled_at ? 'bekor' : '']))}>Excel</button>
      </>}>
      <Days rows={rows} date={(r) => r.created_at} total={(list) => fmtMoney(sum(list))} render={(r) => (
        <Row key={r.id} icon="↓" dim={!!r.cancelled_at}
          title={<>{r.name} <span>— {fmtQty(r.qty, r.unit)}</span></>}
          sub={[r.created_at.slice(11, 16), PAID[r.method] ?? r.method, r.supplier_name, r.user_name, r.cancelled_at && 'bekor qilingan'].filter(Boolean).join(' · ')}
          amount={<b>{fmtMoney(r.total_cost)}</b>} />
      )} />
    </Panel>
  )
}

function ToBuy() {
  const [rows] = useData<ShoppingRow[]>([], 'shopping.list')
  return (
    <>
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
    </>
  )
}
