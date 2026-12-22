import { useState, type FormEvent } from 'react'
import type { PayMethod, Supplier, SupplierHistory } from '../../../shared/types'
import { fmtMoney, fmtQty } from '../../../shared/units'
import { api, Field, Input, Modal, money, Num, Table, useAction, useData, useUi } from '../ui'

const list = (products: string) => products.split(',').map((p) => p.trim()).filter(Boolean)

export function Suppliers() {
  const [rows] = useData<Supplier[]>([], 'suppliers.list')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()
  const q = search.trim().toLowerCase()
  const shown = rows.filter((s) => `${s.name} ${s.phone} ${s.address} ${s.products}`.toLowerCase().includes(q))
  const selected = rows.find((s) => s.id === open)
  return (
    <section>
      <header className="page">
        <h1>Ta'minotchilar</h1>
        <Input placeholder="Ism, telefon yoki mahsulot..." value={search} onValue={setSearch} />
        <button className="primary" onClick={() => setEditing('new')}>+ Ta'minotchi qo'shish</button>
      </header>
      <div className="toolbar"><span className="total">Jami qarzimiz: {fmtMoney(rows.reduce((s, r) => s + Math.max(0, r.debt), 0))}</span></div>
      <Table head={["Ta'minotchi", 'Telefon', 'Mahsulotlari', 'Olingan summa', 'Qarzimiz', 'Oxirgi xarid', '']} empty="Ta'minotchi yo'q">
        {shown.map((s) => (
          <tr key={s.id}>
            <td>{s.name}{s.address && <small className="block muted">{s.address}</small>}{s.note && <small className="block muted">{s.note}</small>}</td>
            <td>{s.phone}</td><td>{list(s.products).map((p) => <span className="badge tag" key={p}>{p}</span>)}</td><td>{fmtMoney(s.bought)}</td>
            <td><b>{s.debt < 0 ? `Ortiqcha to'langan: ${fmtMoney(-s.debt)}` : fmtMoney(s.debt)}</b></td>
            <td>{s.last_purchase?.slice(0, 16) ?? '—'}</td>
            <td className="row-actions">
              <button onClick={() => setOpen(s.id)}>{s.debt > 0 ? "To'lov" : 'Tarix'}</button>
              <button onClick={() => setEditing(s)}>Tahrirlash</button>
              <button onClick={async () => (await confirm(`"${s.name}" o'chirilsinmi?`)) && act(() => api('suppliers.archive', s.id), "O'chirildi")}>O'chirish</button>
            </td>
          </tr>
        ))}
      </Table>
      {editing && <SupplierForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {selected && <Detail supplier={selected} onClose={() => setOpen(null)} />}
    </section>
  )
}

function SupplierForm({ item, onClose }: { item: Supplier | null; onClose: () => void }) {
  const [d, setD] = useState({
    name: item ? (item.last_name ? item.name.slice(0, -item.last_name.length).trim() : item.name) : '',
    last_name: item?.last_name ?? '', phone: item?.phone ?? '+998 ', address: item?.address ?? '', note: item?.note ?? '',
    products: item?.products ?? ''
  })
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch })
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const input = { id: item?.id, ...d, phone: d.phone.trim() === '+998' ? '' : d.phone, products: list(d.products).join(', ') }
    if (await act(() => api('suppliers.save', input), 'Saqlandi')) onClose()
  }
  return (
    <Modal title={item ? "Ta'minotchini tahrirlash" : "Yangi ta'minotchi"} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Ism"><Input value={d.name} onValue={(name) => set({ name })} autoFocus required /></Field>
          <Field label="Familiya"><Input value={d.last_name} onValue={(last_name) => set({ last_name })} /></Field>
          <Field label="Telefon"><Input type="tel" value={d.phone} onValue={(phone) => set({ phone })} /></Field>
          <Field label="Yashash joyi"><Input value={d.address} onValue={(address) => set({ address })} /></Field>
        </div>
        <Field label="Qaysi mahsulotlarni yetkazib beradi"><Input value={d.products} onValue={(products) => set({ products })} /></Field>
        <Field label="Izoh"><Input value={d.note} onValue={(note) => set({ note })} /></Field>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

export function Detail({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const [history] = useData<SupplierHistory>({ purchases: [], payments: [], money: [] }, 'suppliers.history', supplier.id)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('naqd')
  const { act, busy } = useAction()
  const { confirm } = useUi()
  const pay = async (sum: number) => {
    if (await act(() => api('suppliers.pay', supplier.id, sum, method), "To'lov yozildi")) setAmount('')
  }
  const submit = (e: FormEvent) => { e.preventDefault(); pay(money(amount)) }
  return (
    <Modal title={supplier.name} onClose={onClose} wide>
      <p>Telefon: <b>{supplier.phone || '—'}</b> · Yashash joyi: <b>{supplier.address || '—'}</b></p>
      <p>Mahsulotlari: {list(supplier.products).map((p) => <span className="badge tag" key={p}>{p}</span>)}{!supplier.products && '—'}</p>
      {supplier.note && <p className="muted">{supplier.note}</p>}
      <p>Qarzimiz: <b>{fmtMoney(Math.max(0, supplier.debt))}</b>{supplier.debt < 0 && ` · ortiqcha to'langan: ${fmtMoney(-supplier.debt)}`}</p>
      {supplier.debt > 0 && (
        <form onSubmit={submit}>
          <div className="grid2">
            <Field label="To'lov summasi"><Num value={amount} onValue={setAmount} autoFocus /></Field>
            <Field label="To'lov turi">
              <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd</option><option value="karta">Karta</option></select>
            </Field>
          </div>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => pay(supplier.debt)}>To'liq to'lash</button>
            <button className="primary" disabled={busy || !money(amount)}>Qisman to'lash</button>
          </div>
        </form>
      )}
      {history.money.length > 0 && (
        <>
          <h3>Kirim-chiqimdagi pul</h3>
          <Table head={['Sana va vaqt', 'Amal', 'Summa', 'Hisob', 'Izoh']}>
            {history.money.map((e) => (
              <tr key={e.id}>
                <td>{e.created_at}</td><td>{e.direction === 'kirim' ? 'Pul olindi' : 'Pul berildi'}</td><td>{fmtMoney(e.amount)}</td>
                <td>{e.method === 'karta' ? 'Bank kartasi' : 'Naqd pul'}</td><td>{e.note}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
      <h3>Olingan mahsulotlar</h3>
      <Table head={['Sana va vaqt', 'Mahsulot', 'Miqdor', 'Summa', "To'lov"]} empty="Hali xarid yo'q. Ombordagi kirimda shu ta'minotchini tanlang.">
        {history.purchases.map((p) => (
          <tr key={p.id}><td>{p.created_at}</td><td>{p.name}</td><td>{fmtQty(p.qty, p.unit)}</td><td>{fmtMoney(p.total_cost)}</td><td>{p.method}</td></tr>
        ))}
      </Table>
      <h3>To'lovlar</h3>
      <Table head={['Sana va vaqt', 'Summa', 'Turi', 'Kim', '']} empty="To'lov yo'q">
        {history.payments.map((p) => (
          <tr key={p.id} className={p.cancelled_at ? 'cancelled' : ''}>
            <td>{p.created_at}</td><td>{fmtMoney(p.amount)}</td><td>{p.method}</td><td>{p.user_name}</td>
            <td>{!p.cancelled_at && (
              <button onClick={async () => (await confirm(`${fmtMoney(p.amount)} to'lov bekor qilinsinmi?`))
                && act(() => api('suppliers.paymentCancel', p.id), 'Bekor qilindi')}>Bekor qilish</button>
            )}</td>
          </tr>
        ))}
      </Table>
    </Modal>
  )
}
