import { useState } from 'react'
import type { Customer, CustomerEvent } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { exportCsv, Input, Modal, Table, useData } from '../ui'

export function CustomersPage() {
  const [customers] = useData<Customer[]>([], 'customers.list')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Customer | null>(null)
  const q = search.trim().toLowerCase()
  const shown = customers.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q))
  return (
    <section>
      <header className="page">
        <h1>Mijozlar</h1>
        <Input placeholder="Ism yoki telefon..." value={search} onValue={setSearch} />
        <button onClick={() => exportCsv('mijozlar', ['Ism', 'Telefon', 'Zakazlar', 'Xarid summasi', 'Qarz'],
          shown.map((c) => [c.name, c.phone, c.orders, c.spent, c.debt]))}>Excel'ga chiqarish</button>
      </header>
      <p className="muted">Zakaz bergan yoki nasiyaga olgan mijozlar telefon raqami bo'yicha yig'iladi.</p>
      <Table head={['Mijoz', 'Telefon', 'Zakazlar', 'Xarid summasi', 'Qarzi', 'Oxirgi marta', '']} empty="Hozircha mijoz yo'q">
        {shown.map((c) => (
          <tr key={c.key}>
            <td>{c.name}</td><td>{c.phone}</td><td>{c.orders}</td><td>{fmtMoney(c.spent)}</td>
            <td className={c.debt ? 'neg' : ''}>{c.debt ? fmtMoney(c.debt) : '—'}</td><td>{c.last.slice(0, 10)}</td>
            <td><button onClick={() => setOpen(c)}>Tarix</button></td>
          </tr>
        ))}
      </Table>
      {open && <History customer={open} onClose={() => setOpen(null)} />}
    </section>
  )
}

function History({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const [rows] = useData<CustomerEvent[]>([], 'customers.history', customer.key)
  return (
    <Modal title={`${customer.name}, ${customer.phone}`} onClose={onClose} wide>
      <Table head={['Sana', 'Turi', 'Tafsilot', 'Summa']}>
        {rows.map((r, i) => <tr key={i}><td>{r.date.slice(0, 10)}</td><td>{r.kind}</td><td>{r.info}</td><td>{fmtMoney(r.amount)}</td></tr>)}
      </Table>
    </Modal>
  )
}
