import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { ProductPic } from '../menuPhotos'
import type { CancelledOrder, CatalogItem, DebtInput, Order, Payment, Sale, SaleKind, User } from '../../../shared/types'
import { fmtMoney, fmtSold, lineTotal, toBase, type InputUnit } from '../../../shared/units'
import { api, Field, Input, isoDate, Modal, money, Num, num, Table, Tabs, useAction, useData, useUi } from '../ui'
import { DebtForm } from './Payment'
import { AddDebt } from './Debts'
import { isOpenOrder, KassaOrders, OrderSave } from './KassaOrders'

interface CartItem { product: CatalogItem; qty: number }

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '.']

export function Pos({ user }: { user: User }) {
  const [tab, setTab] = useState<'sell' | 'receipts' | 'orders'>('sell')
  const [ordering, setOrdering] = useState(false)
  const [orders] = useData<Order[]>([], 'orders.list')
  const [catalog] = useData<CatalogItem[]>([], 'pos.catalog')
  const [cart, setCart] = useState<CartItem[]>([])
  const [search, setSearch] = useState('')
  const [weighing, setWeighing] = useState<{ product: CatalogItem; qty?: number } | null>(null)
  const [credit, setCredit] = useState(false)
  const [receipt, setReceipt] = useState<number | null>(null)
  const [discount, setDiscount] = useState('')
  // Sotuv turi: zal (standart) yoki yetkazish
  const [kind, setKind] = useState<SaleKind>('zal')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [fee, setFee] = useState('')
  // Rasm ko'rinishi Maxsulotlar bo'limidagi «Rasm» tugmasi bilan boshqariladi
  const [pics] = useData(true, 'pos.showPics')
  const [mixed, setMixed] = useState(false)
  const [addingDebt, setAddingDebt] = useState(false)
  // Ekrandagi klaviatura tanlangan mahsulot miqdoriga yoki chegirmaga yozadi
  const [target, setTarget] = useState<number | 'discount' | null>(null)
  const [typed, setTyped] = useState('')
  const [discountOpen, setDiscountOpen] = useState(false)
  const [header, setHeader] = useState<HTMLElement | null>(null)
  useEffect(() => setHeader(document.getElementById('kbar-slot')), [])
  const [maxDiscount] = useData(0, 'pos.maxDiscount')
  const { act, busy } = useAction()
  const { toast } = useUi()

  // Narx va qoldiq doim katalogdan olinadi
  const lines = cart.flatMap((c) => {
    const product = catalog.find((p) => p.id === c.product.id)
    return product ? [{ product, qty: c.qty }] : []
  })
  const subtotal = lines.reduce((s, l) => s + lineTotal(l.product.price, l.qty, l.product.sale_type), 0)
  // Chegirma so'mda; eng ko'pi savatdagi mahsulotlar jamining maxDiscount foizi
  const limit = Math.floor(subtotal * maxDiscount / 100)
  const setOff = (v: string) => setDiscount(v !== '' && (money(v) || 0) > limit ? String(limit) : v)
  const off = Math.min(money(discount) || 0, limit)
  const feeSum = kind === 'yetkazish' ? money(fee) || 0 : 0
  const total = Math.max(0, subtotal - off) + feeSum

  const discounting = target === 'discount' && lines.length > 0 && maxDiscount > 0
  const active = discounting ? undefined : lines.find((l) => l.product.id === target) ?? lines[lines.length - 1]
  const pick = (next: number | 'discount' | null) => { setTarget(next); setTyped('') }

  const setQty = (product: CatalogItem, qty: number) => {
    if (product.prep_type === 'oldindan' && qty > product.stock) {
      toast(`${product.name}: tayyor qoldiq faqat ${fmtSold(product.stock, product.sale_type)}`, 'warn')
      qty = product.stock
    }
    setCart((prev) => {
      if (qty <= 0) return prev.filter((c) => c.product.id !== product.id)
      return prev.some((c) => c.product.id === product.id)
        ? prev.map((c) => (c.product.id === product.id ? { product, qty } : c))
        : [...prev, { product, qty }]
    })
  }
  const add = (p: CatalogItem) => {
    if (p.prep_type === 'oldindan' && p.stock === 0) return toast(`${p.name}: tayyor qoldiq yo'q`, 'warn')
    const inCart = cart.find((c) => c.product.id === p.id)?.qty ?? 0
    if (p.sale_type === 'vazn') setWeighing({ product: p, qty: inCart || undefined })
    else { setQty(p, inCart + 1); pick(p.id) }
  }

  const press = (key: string) => {
    if (discounting) {
      if (key !== '.') setOff(key === '⌫' ? discount.slice(0, -1) : discount + key)
      return
    }
    if (!active) return
    const { product, qty } = active
    const weight = product.sale_type === 'vazn'
    if (key === '.' && (!weight || typed.includes('.'))) return
    // Birinchi raqam eski miqdor o'rniga yoziladi, ⌫ esa uni tahrirlaydi
    const base = active.product.id === target ? typed : ''
    const next = key === '⌫' ? (base || String(qty)).slice(0, -1) : (key === '.' && !base ? '0.' : base + key)
    if (next.length > 6) return
    // Vazn: nuqtasiz son gramm, nuqtali son kilogramm
    const value = weight ? toBase(Number(next) || 0, next.includes('.') ? 'kg' : 'g') : Number(next)
    const tooMany = product.prep_type === 'oldindan' && value > product.stock
    setTarget(product.id)
    setTyped(tooMany ? '' : next)
    if (value > 0) setQty(product, value)
    else if (!next && !weight) setQty(product, 1)
  }

  const sell = async (payment: Payment, debt?: DebtInput, card?: number) => {
    let sale: Sale | undefined
    const ok = await act(async () => {
      sale = await api<Sale>('pos.sell', { lines: lines.map((l) => ({ productId: l.product.id, qty: l.qty })), payment, debt, card, discount: off, kind, phone, address, fee: feeSum })
    }, 'Sotuv saqlandi')
    if (ok) {
      setCart([])
      setDiscount('')
      setKind('zal'); setPhone(''); setAddress(''); setFee('')
      setDiscountOpen(false)
      setMixed(false)
      setCredit(false)
      pick(null)
      setReceipt(sale!.id)
    }
  }

  return (
    <section className="kassa">
      <header className="pos-tools">
        {tab === 'sell' && <Input className="search" placeholder="Mahsulot qidirish..." value={search} onValue={setSearch} autoFocus />}
        {/* Savatda mahsulot bo'lsa «Buyurtma» uni buyurtma qilib saqlaydi, bo'lmasa bo'limni ochadi */}
        <Tabs value={tab} tabs={[['sell', 'Sotuv'], ['receipts', 'Cheklar'], ['orders', `Buyurtma${orders.filter(isOpenOrder).length > 0 ? ` (${orders.filter(isOpenOrder).length})` : ''}`]]}
          onChange={(next) => (next === 'orders' && tab === 'sell' && lines.length ? setOrdering(true) : setTab(next))} />
      </header>
      {header && tab === 'sell' && maxDiscount > 0 && createPortal(
        <div className="kdiscount">
          <button className={discountOpen && lines.length > 0 ? 'on' : ''} disabled={!lines.length}
            onClick={() => { setDiscountOpen(!discountOpen); pick(discountOpen ? null : 'discount') }}>
            Chegirma{off > 0 && `: ${fmtMoney(off)}`}
          </button>
          {discountOpen && lines.length > 0 && (
            <Num aria-label="Chegirma, so'm" value={discount} onValue={setOff} autoFocus
              placeholder={`${fmtMoney(limit)} gacha`} onFocus={() => pick('discount')}
              onKeyDown={(e) => { if (e.key === 'Enter') { setDiscountOpen(false); pick(null) } }} />
          )}
        </div>, header)}
      {tab === 'receipts' ? <Receipts admin={user.role === 'admin'} onOpen={setReceipt} /> : tab === 'orders' ? (
        <KassaOrders onPaid={setReceipt} />
      ) : (
        <div className="pos-grid">
          <div className="catalog">
            {!catalog.length && (
              <div className="blank"><b>Hozircha mahsulot yo'q</b><span>Mahsulotlarni Admin boshqaruv saytida qo'shadi</span></div>
            )}
            <div className="cards small">
              {catalog.filter((p) => p.name.toLowerCase().includes(search.toLowerCase())).map((p) => (
                <button key={p.id} className={`card tile ${pics ? 'pic' : ''} ${p.prep_type === 'oldindan' && p.stock === 0 ? 'empty' : ''}`} onClick={() => add(p)}>
                  {pics && <ProductPic name={p.name} image={p.image} />}
                  <b>{p.name}</b>
                  <span>{fmtMoney(p.price)}{p.sale_type === 'vazn' && ' / kg'}</span>
                  <small>{p.prep_type === 'oldindan' ? fmtSold(p.stock, p.sale_type) : 'Buyurtmaga'}</small>
                  {p.expired > 0 && <small className="badge bad">muddati o'tgan: {fmtSold(p.expired, p.sale_type)}</small>}
                </button>
              ))}
            </div>
          </div>
          <aside className="cart">
            <div className="cart-half">
              <div className="cart-total"><span>Jami</span><b>{fmtMoney(total)}</b></div>
              <div className="keypad">
                {KEYS.map((k) => (
                  // Fokus chegirma maydonida qolishi uchun
                  <button key={k} type="button" aria-label={k === '⌫' ? "O'chirish" : undefined}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => press(k)}>{k}</button>
                ))}
              </div>
              <div className="pay">
                <button className="primary" disabled={!lines.length || busy} onClick={() => sell('naqd')}>Naqd</button>
                <button className="primary" disabled={!lines.length || busy} onClick={() => sell('karta')}>Karta</button>
                <button disabled={busy} onClick={() => (lines.length ? setCredit(true) : setAddingDebt(true))}>Nasiya</button>
              </div>
              {lines.length > 0 && (
                <div className="cart-links">
                  <button className="link" onClick={() => setMixed(true)}>Aralash to'lov (naqd + karta)</button>
                  <button className="link" onClick={() => { setCart([]); setDiscount(''); setDiscountOpen(false); pick(null) }}>Savatni tozalash</button>
                </div>
              )}
            </div>
            <div className="cart-half list">
              <div className="cart-head">
                <h2>Savat{lines.length > 0 && ` (${lines.length})`}</h2>
                <button className={`kind-toggle ${kind === 'yetkazish' ? 'on' : ''}`} aria-pressed={kind === 'yetkazish'}
                  onClick={() => setKind(kind === 'yetkazish' ? 'zal' : 'yetkazish')}>Yetkazish</button>
              </div>
              {kind === 'yetkazish' && (
                <div className="kind-fields">
                  <Input type="tel" aria-label="Telefon" placeholder="Telefon" value={phone} onValue={setPhone} />
                  <Input aria-label="Manzil" placeholder="Manzil" value={address} onValue={setAddress} />
                  <Num aria-label="Yetkazish haqi" placeholder="Yetkazish haqi, so'm" value={fee} onValue={setFee} />
                </div>
              )}
              <div className="cart-lines">
                {!lines.length && <p className="muted">Mahsulot tanlang</p>}
                {lines.map(({ product, qty }) => (
                  <div className={`cart-line ${active?.product.id === product.id ? 'on' : ''}`} key={product.id} onClick={() => pick(product.id)}>
                    <div className="cart-name">{product.name}<button className="icon" aria-label="Olib tashlash" onClick={() => setQty(product, 0)}>✕</button></div>
                    {product.sale_type === 'vazn' ? (
                      <button onClick={() => setWeighing({ product, qty })}>{fmtSold(qty, 'vazn')}</button>
                    ) : (
                      <span className="stepper">
                        <button aria-label="Kamaytirish" onClick={() => setQty(product, qty - 1)}>−</button>
                        <input aria-label={`${product.name} soni`} inputMode="numeric" value={qty}
                          onChange={(e) => setQty(product, Number(e.target.value.replace(/\D/g, '')) || 1)} />
                        <button aria-label="Ko'paytirish" onClick={() => setQty(product, qty + 1)}>+</button>
                      </span>
                    )}
                    <b>{fmtMoney(lineTotal(product.price, qty, product.sale_type))}</b>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}
      {weighing && <Weigh {...weighing} onClose={() => setWeighing(null)} onSave={(q) => { setQty(weighing.product, q); pick(weighing.product.id); setWeighing(null) }} />}
      {credit && (
        <DebtForm total={total} busy={busy} onClose={() => setCredit(false)} onSubmit={(d) => sell('nasiya', d)}
          goods={lines.map((l) => `${l.product.name} — ${fmtSold(l.qty, l.product.sale_type)}`)} />
      )}
      {mixed && <Mixed total={total} busy={busy} onClose={() => setMixed(false)} onPay={(card) => sell('aralash', undefined, card)} />}
      {addingDebt && <AddDebt onClose={() => setAddingDebt(false)} />}
      {ordering && (
        <OrderSave lines={lines.map((l) => ({ productId: l.product.id, qty: l.qty }))} total={subtotal} onClose={() => setOrdering(false)}
          onSaved={() => { setOrdering(false); setCart([]); setDiscount(''); setDiscountOpen(false); setKind('zal'); setPhone(''); setAddress(''); setFee(''); pick(null); setTab('orders') }} />
      )}
      {receipt !== null && <ReceiptModal id={receipt} onClose={() => setReceipt(null)} />}
    </section>
  )
}

function Mixed({ total, busy, onPay, onClose }: { total: number; busy: boolean; onPay: (card: number) => void; onClose: () => void }) {
  const [cash, setCash] = useState('')
  const card = total - money(cash)
  const ok = money(cash) > 0 && card > 0
  return (
    <Modal title="Aralash to'lov" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) onPay(card) }}>
        <p className="total">Jami: {fmtMoney(total)}</p>
        <Field label="Naqd berilgan qismi (so'm)"><Num value={cash} onValue={setCash} placeholder="Naqd" autoFocus /></Field>
        <p className="total">Kartadan: {fmtMoney(Math.max(0, card))}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={!ok || busy}>To'lovni tasdiqlash</button>
        </div>
      </form>
    </Modal>
  )
}

function Weigh({ product, qty, onSave, onClose }: { product: CatalogItem; qty?: number; onSave: (grams: number) => void; onClose: () => void }) {
  const [value, setValue] = useState(qty ? String(qty) : '')
  const [unit, setUnit] = useState<InputUnit>('g')
  const grams = toBase(num(value) || 0, unit)
  const submit = (e: FormEvent) => { e.preventDefault(); if (grams > 0) onSave(grams) }
  return (
    <Modal title={`${product.name}: vazni`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid2">
          <Field label="Vazn"><Num value={value} onValue={setValue} autoFocus /></Field>
          <Field label="Birlik">
            <select value={unit} onChange={(e) => setUnit(e.target.value as InputUnit)}><option>g</option><option>kg</option></select>
          </Field>
        </div>
        <p className="total">{fmtMoney(lineTotal(product.price, grams, 'vazn'))}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={grams <= 0}>Savatga</button>
        </div>
      </form>
    </Modal>
  )
}

export function ReceiptModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [html] = useData('', 'pos.receipt', id)
  const { act, busy } = useAction()
  return (
    <Modal title={`Chek №${id}`} onClose={onClose}>
      {html ? <iframe className="receipt" title="Chek" srcDoc={html} sandbox="allow-same-origin" /> : <div className="receipt" />}
      <div className="actions">
        <button onClick={onClose}>Yopish</button>
        <button className="primary" disabled={busy} autoFocus onClick={() => act(() => api('pos.print', id))}>Chop etish</button>
      </div>
    </Modal>
  )
}

function Receipts({ admin, onOpen }: { admin: boolean; onOpen: (id: number) => void }) {
  const [date, setDate] = useState(isoDate())
  const [sales] = useData<Sale[]>([], 'pos.sales', date)
  const [cancelled] = useData<CancelledOrder[]>([], 'pos.cancelledOrders', date)
  // Atmen qilingan buyurtmalar ham shu ro'yxatda vaqti bo'yicha turadi
  const rows = [
    ...sales.map((s) => ({ time: s.created_at, sale: s, order: null as CancelledOrder | null })),
    ...cancelled.map((o) => ({ time: o.at, sale: null as Sale | null, order: o }))
  ].sort((a, b) => b.time.localeCompare(a.time))
  const { act } = useAction()
  const { confirm } = useUi()
  return (
    <>
      {admin && <p><input type="date" aria-label="Sana" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></p>}
      <Table head={['№', 'Vaqt', 'Mahsulotlar', 'Summa', "To'lov", 'Kassir', '']} empty="Bu kunda sotuv yo'q">
        {rows.map(({ sale: s, order: o }) => o ? (
          <tr key={`z${o.id}`} className="cancelled">
            <td>{o.id}<small className="muted block"> buyurtma</small></td><td>{o.at.slice(11, 16)}</td>
            <td>{o.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')}</td>
            <td>{fmtMoney(o.total)}</td>
            <td><span className="badge">buyurtma atmen</span></td>
            <td>{o.user_name}</td>
            <td></td>
          </tr>
        ) : s && (
          <tr key={s.id} className={s.cancelled_at ? 'cancelled' : ''}>
            <td>{s.id}</td><td>{s.created_at.slice(11, 16)}</td>
            <td>{s.items.map((i) => `${i.name} (${fmtSold(i.qty, i.sale_type)})`).join(', ')}</td>
            <td>{fmtMoney(s.total)}</td>
            <td>{s.payment}{s.customer && `: ${s.customer}`}{s.kind === 'yetkazish' && <small className="muted"> · yetkazish</small>}</td>
            <td>{s.user_name}</td>
            <td className="row-actions">
              <button onClick={() => onOpen(s.id)}>Chek</button>
              {s.cancelled_at ? <span className="badge">bekor qilingan</span> : admin && (
                <button onClick={async () => (await confirm(`Chek №${s.id} bekor qilinsinmi? Qoldiq va pul qaytariladi.`))
                  && act(() => api('pos.cancel', s.id), 'Sotuv bekor qilindi')}>Bekor qilish</button>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  )
}
