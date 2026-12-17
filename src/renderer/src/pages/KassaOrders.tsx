import { useState, type FormEvent } from 'react'
import type { Order } from '../../../shared/types'
import { fmtMoney, fmtSold } from '../../../shared/units'
import { api, Field, Input, isoDate, Modal, useAction, useData, useUi } from '../ui'
import { Deliver } from './OrderPay'

export const isOpenOrder = (o: Order) => o.status === 'yangi' || o.status === 'tayyorlanmoqda' || o.status === 'tayyor'
const STATE: Record<string, string> = { yangi: 'Yangi', tayyorlanmoqda: 'Tayyorlanmoqda', tayyor: 'Tayyor' }

/** Savatdagi mahsulotlarni to'lovsiz buyurtma qilib saqlaydi (telefon bilan). */
export function OrderSave({ lines, total, onClose, onSaved }: {
  lines: { productId: number; qty: number }[]; total: number; onClose: () => void; onSaved: () => void
}) {
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api('orders.create', {
      customer_name: name.trim() || phone.trim(), phone, ready_date: isoDate(), ready_time: time, note, advance: 0, method: 'naqd', lines
    }), 'Buyurtma saqlandi')
    if (ok) onSaved()
  }
  return (
    <Modal title="Buyurtma qabul qilish" onClose={onClose}>
      <form onSubmit={save}>
        <p className="total">{fmtMoney(total)}</p>
        <Field label="Telefon raqami"><Input type="tel" value={phone} onValue={setPhone} placeholder="+998 90 123 45 67" autoFocus required /></Field>
        <Field label="Ismi (ixtiyoriy)"><Input value={name} onValue={setName} /></Field>
        <Field label="Olib ketish vaqti (ixtiyoriy)"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Izoh (ixtiyoriy)"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: yozuv, qadoq, qo'shimcha so'rov" /></Field>
        <p className="muted">To'lov mijoz kelganda olinadi. Buyurtmalar bo'limida turadi.</p>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}

/** Kassadagi alohida bo'lim: to'lanmagan buyurtmalar. Ustiga bosilsa mahsulot va narxlar bilan to'lov oynasi ochiladi. */
export function KassaOrders({ onPaid }: { onPaid: (saleId: number) => void }) {
  const [orders] = useData<Order[]>([], 'orders.list')
  const [paying, setPaying] = useState<Order | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()
  const open = orders.filter(isOpenOrder).sort((a, b) => (a.ready_date + a.ready_time).localeCompare(b.ready_date + b.ready_time) || a.id - b.id)
  return (
    <div className="orders-board">
      {!open.length && <div className="blank"><b>Buyurtma yo'q</b><span>Savatga mahsulot tanlab «Buyurtma» tugmasini bosing</span></div>}
      <div className="order-cards">
        {open.map((o) => (
          <div key={o.id} className="order-card" role="button" tabIndex={0} onClick={() => setPaying(o)}
            onKeyDown={(e) => e.key === 'Enter' && setPaying(o)}>
            <div className="order-top"><b>№{o.id} · {o.customer_name}</b><span className="order-state" onClick={(e) => e.stopPropagation()}>
                <button className="order-cancel" title="Buyurtmani bekor qilish" aria-label="Buyurtmani bekor qilish"
                  onClick={async () => (await confirm(`Buyurtma №${o.id} bekor qilinsinmi?`)) && act(() => api('orders.cancel', o.id), 'Buyurtma bekor qilindi')}>Atmen</button>
                <span className={`badge ${o.status === 'tayyor' ? 'ready' : ''}`}>{STATE[o.status]}</span>
              </span></div>
            <div className="muted">{[o.phone, o.ready_time && `soat ${o.ready_time}`, o.ready_date !== isoDate() && o.ready_date].filter(Boolean).join(' · ')}</div>
            <ul>{o.items.map((i) => <li key={i.product_id}>{i.name} <small>{fmtSold(i.qty, i.sale_type)}</small></li>)}</ul>
            {o.note && <p className="order-note">{o.note}</p>}
            <div className="order-foot">
              <b>{fmtMoney(o.total - o.advance)}</b>
              <span onClick={(e) => e.stopPropagation()}>
                {o.status === 'yangi' && <button onClick={() => act(() => api('orders.start', o.id))}>Tayyorlash</button>}
              </span>
            </div>
          </div>
        ))}
      </div>
      {paying && <Deliver order={paying} onClose={() => setPaying(null)} onDone={(id) => { setPaying(null); onPaid(id) }} />}
    </div>
  )
}
