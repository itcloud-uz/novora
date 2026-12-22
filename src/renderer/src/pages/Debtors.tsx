import { useState, type FormEvent } from 'react'
import { CATALOG, type Debtor, type DebtorDetail, type DebtorOp, type Ingredient, type PayMethod, type Supplier } from '../../../shared/types'
import { baseOf, factor, fmtMoney, fmtNum, fmtQty, INPUT_UNITS, toBase, type InputUnit } from '../../../shared/units'
import { api, exportCsv, Field, Input, isoDate, Modal, money, Num, num, useAction, useData, useUi } from '../ui'
import { DebtModal } from './Debts'
import { Days, Panel, Row } from './Panel'
import { Detail as SupplierDetail } from './Suppliers'

const fullName = (d: Debtor) => `${d.first_name} ${d.last_name}`.trim()
const KIND: Record<DebtorOp['kind'], string> = {
  berdik: 'Biz berdik', oldik: 'Biz oldik', tolov_kirim: "Bizga to'lov", tolov_chiqim: "Biz to'ladik"
}

/** Moliya → Qarzdorlik: qarzdor kartochkalari, mahsulot qarzi, to'lovlar va ta'minotchilardan qarz. */
export function Debtors() {
  const [debtors] = useData<Debtor[]>([], 'debtors.list')
  const [suppliers] = useData<Supplier[]>([], 'suppliers.list')
  const [supplierId, setSupplierId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [paying, setPaying] = useState<{ id: number; direction: 'kirim' | 'chiqim' } | null>(null)
  const q = search.trim().toLowerCase()
  const shown = debtors.filter((d) => `${d.first_name} ${d.last_name} ${d.phone} ${d.address}`.toLowerCase().includes(q))
  // Ta'minotchidan qarz (nasiya kirim) ham shu jadvallarda; hisobi Ta'minotchilar oynasida yuritiladi
  const owing = suppliers.filter((s) => s.debt !== 0 && `${s.name} ${s.last_name} ${s.phone}`.toLowerCase().includes(q))
  const supplier = suppliers.find((s) => s.id === supplierId)
  const selected = debtors.find((d) => d.id === open)
  const payer = debtors.find((d) => d.id === paying?.id)
  const remove = useRemove()

  if (selected) return <Profile debtor={selected} onBack={() => setOpen(null)} />

  const name = (d: Debtor) => <button className="link" onClick={() => setOpen(d.id)}>{fullName(d)}</button>
  const column = (side: 'we_owe' | 'they_owe') => {
    const list = shown.filter((d) => d[side] > 0)
    const we = side === 'we_owe'
    const firms = owing.filter((s) => (we ? s.debt > 0 : s.debt < 0))
    const sum = list.reduce((a, d) => a + d[side], 0) + firms.reduce((a, s) => a + Math.abs(s.debt), 0)
    return (
      <div className="owe-col">
        <h4><span>{we ? 'Biz qarzmiz' : 'Bizga qarz'}</span><b>{fmtMoney(sum)}</b></h4>
        {!list.length && !firms.length && <p className="muted">Qarz yo'q.</p>}
        {firms.map((s) => (
          <Row key={`t${s.id}`} icon={we ? '↑' : '↓'} tone="chiqim"
            title={<button className="link" onClick={() => setSupplierId(s.id)}>{s.name}</button>}
            sub={<>
              <strong className="neg">{fmtMoney(Math.abs(s.debt))}</strong> · {['ta\'minotchi', s.phone].filter(Boolean).join(' · ')}
              {s.owed.map((p) => <span className="block" key={p.id}>{p.name}: {fmtQty(p.qty, p.unit)} = {fmtMoney(p.total_cost)} ({p.created_at.slice(0, 10)})</span>)}
            </>}
            actions={<button onClick={() => setSupplierId(s.id)}>{we ? "To'lash" : 'Tarix'}</button>} />
        ))}
        {list.map((d) => (
          <Row key={d.id} icon={we ? '↑' : '↓'} tone="chiqim" title={name(d)}
            sub={<><strong className="neg">{fmtMoney(d[side])}</strong> · {d.phone}</>}
            actions={<>
              <button onClick={() => setOpen(d.id)}>Tarix</button>
              {we
                ? <button onClick={() => setPaying({ id: d.id, direction: 'chiqim' })}>To'lash</button>
                // Kassadagi nasiya kartochka ichidagi tarixdan yopiladi
                : <button onClick={() => (d.sales_debt ? setOpen(d.id) : setPaying({ id: d.id, direction: 'kirim' }))}>Qabul qilish</button>}
            </>} />
        ))}
      </div>
    )
  }
  const rest = shown.filter((d) => !d.they_owe && !d.we_owe)

  return (
    <>
      <Panel title="Qarzdorlar" empty={!shown.length && !owing.length && "Qarzdor yo'q. «+ Qarzdor» tugmasi bilan kiriting."}
        tools={<>
          <Input placeholder="Qidirish..." value={search} onValue={setSearch} />
          <button onClick={() => exportCsv('qarzdorlar', ['Ism', 'Familiya', 'Telefon', 'Yashash joyi', 'Bizga qarzi', 'Biz qarzmiz'],
            shown.map((d) => [d.first_name, d.last_name, d.phone, d.address, d.they_owe, d.we_owe])
              .concat(owing.map((s) => [s.name, '', s.phone, s.address, Math.max(-s.debt, 0), Math.max(s.debt, 0)])))}>Excel</button>
          <button className="primary" onClick={() => setAdding(true)}>+ Qarzdor</button>
        </>}>
        {(shown.length > 0 || owing.length > 0) && <div className="owe-cols">{column('we_owe')}{column('they_owe')}</div>}
        {rest.map((d) => (
          <Row key={d.id} icon={d.settled ? '✓' : d.first_name.slice(0, 1).toUpperCase()} tone={d.settled ? 'kirim' : 'info'}
            title={name(d)} sub={d.phone}
            actions={<>
              <button onClick={() => setOpen(d.id)}>Tarix</button>
              <button onClick={() => remove(d)}>O'chirish</button>
            </>}
            amount={d.settled ? <b className="pos">Hisob yopilgan</b> : <small>Qarz yozilmagan</small>} />
        ))}
      </Panel>
      {adding && <DebtorForm item={null} onClose={() => setAdding(false)} />}
      {supplier && <SupplierDetail supplier={supplier} onClose={() => setSupplierId(null)} />}
      {payer && paying && <PayForm debtor={payer} direction={paying.direction} onClose={() => setPaying(null)} />}
    </>
  )
}

function DebtorForm({ item, onClose }: { item: Debtor | null; onClose: () => void }) {
  const [d, setD] = useState({
    first_name: item?.first_name ?? '', last_name: item?.last_name ?? '', phone: item?.phone ?? '+998 ',
    address: item?.address ?? '', note: item?.note ?? ''
  })
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch })
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (await act(() => api('debtors.save', { ...d, id: item?.id }), 'Saqlandi')) onClose()
  }
  return (
    <Modal title={item ? "Qarzdor ma'lumotini tahrirlash" : 'Yangi qarzdor'} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Ism"><Input value={d.first_name} onValue={(first_name) => set({ first_name })} autoFocus required /></Field>
          <Field label="Familiya"><Input value={d.last_name} onValue={(last_name) => set({ last_name })} /></Field>
          <Field label="Telefon"><Input type="tel" value={d.phone} onValue={(phone) => set({ phone })} required /></Field>
          <Field label="Yashash joyi"><Input value={d.address} onValue={(address) => set({ address })} /></Field>
        </div>
        <Field label="Izoh"><Input value={d.note} onValue={(note) => set({ note })} /></Field>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

/** Qarzdorni ro'yxatdan o'chirish (faqat Admin, hisob yopiq bo'lsa). */
function useRemove() {
  const { act } = useAction()
  const { confirm } = useUi()
  return async (d: Debtor) => (await confirm(`"${fullName(d)}" ro'yxatdan o'chirilsinmi? Uning tarixi ham ko'rinmay qoladi.`))
    && act(() => api('debtors.archive', d.id), "O'chirildi")
}

const METHOD = (m: string) => (m === 'karta' ? 'Bank kartasi' : 'Naqd pul')

interface Event {
  key: string; at: string; title: string; goods: string[]; note: string; who: string | null; amount: number
  /** 'berdik' va 'oldik' qarz yozuvi, qolgani to'lov */
  kind: DebtorOp['kind']; cancelled?: boolean; left?: number; op?: DebtorOp; debtId?: number
}

/** Barcha yozuvlar bitta tarixda: mahsulot qarzi, to'lovlar va Kassadagi nasiya. */
function historyOf({ ops, debts }: DebtorDetail): Event[] {
  const list: Event[] = ops.map((o) => ({
    key: `o${o.id}`, at: o.created_at, kind: o.kind, amount: o.amount, note: o.note, who: o.user_name, cancelled: !!o.cancelled_at, op: o,
    title: KIND[o.kind] + (o.method ? ` (${METHOD(o.method)})` : ''),
    goods: o.items.map((i) => `${i.name}: ${fmtQty(i.qty, i.base)} × ${fmtNum(i.price)} / ${i.unit} = ${fmtMoney(i.total)}`)
  }))
  for (const d of debts) {
    list.push({
      key: `d${d.id}`, at: d.created_at, kind: 'berdik', amount: d.total, note: '', who: d.user_name, debtId: d.id, left: d.remaining,
      title: d.sale_id ? 'Kassadan nasiya' : 'Eski qarz', goods: d.items ? [d.items] : []
    })
    if (d.advance > 0) {
      list.push({ key: `a${d.id}`, at: d.created_at, kind: 'tolov_kirim', amount: d.advance, note: '', who: d.user_name, title: "Boshlang'ich to'lov", goods: [] })
    }
    for (const p of d.payments) {
      list.push({ key: `p${p.id}`, at: p.created_at, kind: 'tolov_kirim', amount: p.amount, note: '', who: p.user_name, title: `Nasiya to'lovi (${METHOD(p.method)})`, goods: [] })
    }
  }
  return list.sort((x, y) => y.at.localeCompare(x.at))
}

function Profile({ debtor, onBack }: { debtor: Debtor; onBack: () => void }) {
  const [data] = useData<DebtorDetail>({ ops: [], debts: [] }, 'debtors.detail', debtor.id)
  const [editing, setEditing] = useState(false)
  const [goods, setGoods] = useState<{ kind: 'berdik' | 'oldik'; op?: DebtorOp } | null>(null)
  const [paying, setPaying] = useState<'kirim' | 'chiqim' | null>(null)
  const [saleDebt, setSaleDebt] = useState<number | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()
  const remove = useRemove()
  const openDebt = data.debts.find((d) => d.id === saleDebt)
  const history = historyOf(data)
  const total = (kind: DebtorOp['kind'], list = history) => list.filter((e) => e.kind === kind && !e.cancelled).reduce((s, e) => s + e.amount, 0)
  const cancel = async (o: DebtorOp) => (await confirm(`${KIND[o.kind]}: ${fmtMoney(o.amount)} bekor qilinsinmi?`))
    && act(() => api('debtors.opCancel', o.id), 'Bekor qilindi')
  const row = (e: Event) => {
    const isDebt = e.kind === 'berdik' || e.kind === 'oldik'
    return (
      <Row key={e.key} dim={e.cancelled} icon={isDebt ? (e.kind === 'berdik' ? '↑' : '↓') : '✓'} tone={isDebt ? 'chiqim' : 'kirim'}
        title={e.title}
        sub={<>
          {e.goods.map((g, i) => <span className="block" key={i}>{g}</span>)}
          {[e.at.slice(11, 16), e.who, e.note, e.cancelled && 'bekor qilingan'].filter(Boolean).join(' · ')}
        </>}
        actions={e.debtId ? <button onClick={() => setSaleDebt(e.debtId!)}>{e.left ? "To'lov" : 'Batafsil'}</button>
          : e.op && !e.cancelled && <>
            {isDebt && <button onClick={() => setGoods({ kind: e.kind as 'berdik' | 'oldik', op: e.op })}>Tahrirlash</button>}
            <button onClick={() => cancel(e.op!)}>Bekor qilish</button>
          </>}
        amount={<b className={isDebt ? 'neg' : 'pos'}>{fmtMoney(e.amount)}</b>}
        note={e.left ? `qolgan: ${fmtMoney(e.left)}` : undefined} />
    )
  }
  // Chapda biz olganimiz va to'laganimiz, o'ngda biz berganimiz va bizga to'langani
  const column = (title: string, owed: number, debt: 'berdik' | 'oldik', payment: 'tolov_kirim' | 'tolov_chiqim') => {
    const list = history.filter((e) => e.kind === debt || e.kind === payment)
    return (
      <div className="owe-col hist">
        <h4 className={owed ? '' : 'paid'}><span>{title}</span><b>{owed ? fmtMoney(owed) : "✓ Qarz yo'q"}</b></h4>
        <p className="owe-sum">
          {debt === 'berdik' ? 'Biz berdik' : 'Biz oldik'}: <b>{fmtMoney(total(debt, list))}</b>
          {' · '}{payment === 'tolov_kirim' ? "Bizga to'lagan" : "Biz to'laganmiz"}: <b>{fmtMoney(total(payment, list))}</b>
        </p>
        {!list.length && <p className="muted">Yozuv yo'q.</p>}
        <Days rows={list} date={(e) => e.at} render={row} />
      </div>
    )
  }

  return (
    <>
      <div className="toolbar">
        <button onClick={onBack}>← Ro'yxatga</button>
        <button className="primary" onClick={() => setGoods({ kind: 'berdik' })}>+ Mahsulot berdik</button>
        <button onClick={() => setGoods({ kind: 'oldik' })}>+ Mahsulot oldik</button>
        {debtor.goods_given > 0 && <button onClick={() => setPaying('kirim')}>To'lov qabul qilish</button>}
        {debtor.goods_taken > 0 && <button onClick={() => setPaying('chiqim')}>To'lov berish</button>}
        <button onClick={() => exportCsv(`qarzdor-${fullName(debtor)}`, ['Sana', 'Amal', 'Mahsulotlar', 'Summa', 'Izoh', 'Kim', 'Holati'],
          history.map((e) => [e.at, e.title, e.goods.join('; '), e.amount, e.note, e.who, e.cancelled ? 'bekor' : '']))}>Excel</button>
      </div>
      <div className="debtor">
        <div>
          <h3>{fullName(debtor)}</h3>
          <p>Telefon: <b>{debtor.phone}</b></p>
          <p>Yashash joyi: <b>{debtor.address || '—'}</b></p>
          {debtor.note && <p className="muted">{debtor.note}</p>}
          <button onClick={() => setEditing(true)}>Tahrirlash</button>
          {!debtor.they_owe && !debtor.we_owe && <button onClick={() => remove(debtor)}>O'chirish</button>}
        </div>
      </div>

      <div className="owe-cols history-cols">
        {column('Biz qarzmiz', debtor.we_owe, 'oldik', 'tolov_chiqim')}
        {column('Bizga qarz', debtor.they_owe, 'berdik', 'tolov_kirim')}
      </div>

      {editing && <DebtorForm item={debtor} onClose={() => setEditing(false)} />}
      {goods && <GoodsForm debtor={debtor} {...goods} onClose={() => setGoods(null)} />}
      {paying && <PayForm debtor={debtor} direction={paying} onClose={() => setPaying(null)} />}
      {openDebt && <DebtModal debt={openDebt} admin onClose={() => setSaleDebt(null)} />}
    </>
  )
}

interface Line { name: string; qty: string; unit: InputUnit; price: string }

function GoodsForm({ debtor, kind, op, onClose }: { debtor: Debtor; kind: 'berdik' | 'oldik'; op?: DebtorOp; onClose: () => void }) {
  const [stock] = useData<Ingredient[]>([], 'stock.list')
  const [lines, setLines] = useState<Line[]>(() => op
    ? op.items.map((i) => ({ name: i.name, qty: String(i.qty / factor(i.unit)), unit: i.unit, price: String(i.price) }))
    : [{ name: '', qty: '', unit: 'kg', price: '' }])
  const [note, setNote] = useState(op?.note ?? '')
  const nowValue = () => `${isoDate()}T${new Date().toTimeString().slice(0, 5)}`
  const [at, setAt] = useState(() => op ? op.created_at.slice(0, 16).replace(' ', 'T') : nowValue())
  const { act, busy } = useAction()

  // Berishda faqat ombordagi mahsulot; olishda ro'yxatdagi yangi mahsulot ham bo'lishi mumkin
  const names = kind === 'berdik' ? stock.map((i) => i.name) : [...new Set([...stock.map((i) => i.name), ...CATALOG])]
  const ingredient = (name: string) => stock.find((i) => i.name.toLowerCase() === name.toLowerCase())
  const unitsOf = (name: string): InputUnit[] => {
    const i = ingredient(name)
    return i ? INPUT_UNITS[i.unit] : ['kg', 'g', 'litr', 'ml', 'dona']
  }
  const set = (index: number, patch: Partial<Line>) => setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  const pick = (index: number, name: string) =>
    set(index, { name, unit: ingredient(name) ? unitsOf(name)[0] : name === 'tuxum' ? 'dona' : name === 'sut' ? 'litr' : 'kg' })
  const lineSum = (l: Line) => Math.round(((money(l.price) || 0) * toBase(num(l.qty) || 0, l.unit)) / factor(l.unit))
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const input = {
      debtor_id: debtor.id, kind, note, at,
      items: lines.map((l) => ({ name: l.name, qty: num(l.qty), unit: l.unit, price: money(l.price) }))
    }
    if (await act(() => op ? api('debtors.opUpdate', op.id, input) : api('debtors.opAdd', input), 'Saqlandi')) onClose()
  }
  const title = kind === 'berdik' ? 'Biz mahsulot berdik' : 'Biz mahsulot oldik'
  return (
    <Modal title={`${fullName(debtor)}: ${title}${op ? ' (tahrirlash)' : ''}`} onClose={onClose} wide>
      <form onSubmit={save}>
        {lines.map((l, index) => {
          const found = ingredient(l.name)
          return (
            <div className="goods-row" key={index}>
              <Field label="Ombordagi mahsulot">
                <select value={l.name} onChange={(e) => pick(index, e.target.value)} required>
                  <option value="" disabled>Tanlang</option>
                  {names.map((n) => <option key={n} value={n}>{n}{ingredient(n) ? ` (bor ${fmtQty(ingredient(n)!.qty, ingredient(n)!.unit)})` : ''}</option>)}
                </select>
              </Field>
              <Field label="Miqdor"><Num value={l.qty} onValue={(qty) => set(index, { qty })} required /></Field>
              <Field label="Birlik">
                <select value={l.unit} onChange={(e) => set(index, { unit: e.target.value as InputUnit })}>
                  {(found && baseOf(l.unit) === found.unit || !found ? unitsOf(l.name) : INPUT_UNITS[found.unit]).map((u) => <option key={u}>{u}</option>)}
                </select>
              </Field>
              <Field label={`1 ${l.unit === 'g' ? 'g' : l.unit === 'ml' ? 'ml' : l.unit} narxi (so'm)`}><Num value={l.price} onValue={(price) => set(index, { price })} required /></Field>
              <b className="goods-sum">{fmtMoney(lineSum(l))}</b>
              <button type="button" className="icon" aria-label="Olib tashlash" disabled={lines.length === 1}
                onClick={() => setLines(lines.filter((_, i) => i !== index))}>✕</button>
            </div>
          )
        })}
        <button type="button" onClick={() => setLines([...lines, { name: '', qty: '', unit: 'kg', price: '' }])}>+ Mahsulot qo'shish</button>
        <div className="grid2">
          <Field label="Sana va soat"><input type="datetime-local" value={at} max={nowValue()} onChange={(e) => setAt(e.target.value)} required /></Field>
          <Field label="Izoh"><Input value={note} onValue={setNote} /></Field>
        </div>
        <p className="total">Jami: {fmtMoney(lines.reduce((s, l) => s + lineSum(l), 0))}</p>
        <p className="muted">{kind === 'berdik' ? "Mahsulot ombordan ayiriladi va qarzdorning bizga qarzi oshadi." : "Mahsulot omborga qo'shiladi va bizning qarzimiz oshadi."}</p>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

function PayForm({ debtor, direction, onClose }: { debtor: Debtor; direction: 'kirim' | 'chiqim'; onClose: () => void }) {
  const left = direction === 'kirim' ? debtor.goods_given : debtor.goods_taken
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const { act, busy } = useAction()
  const pay = async (sum: number) => {
    if (await act(() => api('debtors.pay', debtor.id, direction, sum, method), "To'lov yozildi")) onClose()
  }
  const submit = (e: FormEvent) => { e.preventDefault(); pay(money(amount)) }
  return (
    <Modal title={`${fullName(debtor)}: ${direction === 'kirim' ? "to'lov qabul qilish" : "to'lov berish"}`} onClose={onClose}>
      <p>Qolgan qarz: <b className="neg">{fmtMoney(left)}</b></p>
      <form onSubmit={submit}>
        <div className="grid2">
          <Field label="Summa (so'm)"><Num value={amount} onValue={setAmount} autoFocus /></Field>
          <Field label="Hisob">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd pul</option><option value="karta">Bank kartasi</option></select>
          </Field>
        </div>
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => pay(left)}>To'liq yopish</button>
          <button className="primary" disabled={busy || !money(amount)}>Qisman to'lash</button>
        </div>
      </form>
    </Modal>
  )
}
