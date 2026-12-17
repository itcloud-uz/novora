import { useState } from 'react'
import type { DebtInput, Order, Payment } from '../../../shared/types'
import { fmtMoney, fmtSold, lineTotal } from '../../../shared/units'
import { api, Modal, useAction } from '../ui'
import { DebtForm } from './Payment'

/** Zakazni topshirish: mahsulotlar, narx va to'lov. Kassada ham, saytda ham ishlatiladi. */
export function Deliver({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (saleId: number) => void }) {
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
      {order.note && <p className="order-note">{order.note}</p>}
      <div className="order-items">
        {order.items.map((i) => (
          <div key={i.product_id}><span>{i.name} <small className="muted">{fmtSold(i.qty, i.sale_type)} × {fmtMoney(i.price)}{i.sale_type === 'vazn' ? ' / kg' : ''}</small></span><b>{fmtMoney(lineTotal(i.price, i.qty, i.sale_type))}</b></div>
        ))}
      </div>
      <p>Summa: {fmtMoney(order.total)}{order.advance > 0 && ` · Avans: ${fmtMoney(order.advance)}`}</p>
      <p className="total">Olinishi kerak: {fmtMoney(due)}</p>
      <div className="pay">
        <button className="primary big" disabled={busy} onClick={() => deliver('naqd')}>Naqd</button>
        <button className="primary big" disabled={busy} onClick={() => deliver('karta')}>Karta</button>
        <button className="big" disabled={busy || due <= 0} onClick={() => setCredit(true)}>Nasiya</button>
      </div>
    </Modal>
  )
}
