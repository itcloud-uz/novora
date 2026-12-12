import { useState } from 'react'
import { CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Dashboard as Data, Shift } from '../../../shared/types'
import { fmtMoney, fmtNum, fmtQty, fmtSold } from '../../../shared/units'
import { isoDate, RangeFilter, rangeOf, Table, useData } from '../ui'
import { Stat } from './Finance'

// Rang tartibi rang ko'rligi tekshiruvidan o'tgan; tartibini o'zgartirmang
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17']
const OTHER = '#8a8a8a'
const EMPTY: Data = { revenue: 0, cost: 0, expenses: 0, profit: 0, debt: 0, daily: [], products: [], expenseTypes: [], low: [], today: [] }

const money = (v: unknown) => fmtMoney(Number(v))
const short = (v: number) => (Math.abs(v) >= 1e6 ? `${fmtNum(v / 1e6)} mln` : Math.abs(v) >= 1e3 ? `${fmtNum(v / 1e3)} ming` : String(v))

export function Dashboard() {
  const [range, setRange] = useState(rangeOf('hafta'))
  const [d] = useData<Data>(EMPTY, 'dashboard.get', range.from, range.to)
  const [table, setTable] = useState(false)
  const [allShifts] = useData<Shift[]>([], 'shift.list')
  const shifts = allShifts.filter((s) => s.opened_at.slice(0, 10) >= range.from && s.opened_at.slice(0, 10) <= range.to)

  return (
    <section>
      <header className="page">
        <h1>Dashboard</h1>
        <RangeFilter value={range} onChange={setRange} />
      </header>
      <div className="stats">
        <Stat label="Savdo" value={d.revenue} />
        <Stat label="Tannarx" value={d.cost} />
        <Stat label="Rasxod" value={d.expenses} />
        <Stat label="Sof foyda" value={d.profit} tone={d.profit < 0 ? 'neg' : 'pos'} />
        <Stat label="Jami qarzdorlik" value={d.debt} />
      </div>

      <div className="panel">
        <h3>Kassa: xodimlar bo'yicha savdo</h3>
        <Table head={['Xodim', 'Boshlandi', 'Tugadi', 'Cheklar', 'Savdo', 'Naqd', 'Karta', 'Nasiya']} empty="Bu oraliqda smena yo'q">
          {shifts.map((s) => (
            <tr key={s.id}>
              <td>{s.user_name}</td><td>{s.opened_at.slice(0, 16)}</td>
              <td>{s.closed_at ? s.closed_at.slice(0, 16) : <span className="badge warn">ishlayapti</span>}</td>
              <td>{s.sales}</td><td>{fmtMoney(s.revenue)}</td><td>{fmtMoney(s.cash)}</td><td>{fmtMoney(s.card)}</td><td>{fmtMoney(s.credit)}</td>
            </tr>
          ))}
        </Table>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>Kunlik savdo, foyda va rasxod</h3>
          <button className="link" onClick={() => setTable(!table)}>{table ? 'Grafik' : 'Jadval'}</button>
        </div>
        {table ? (
          <Table head={['Kun', 'Savdo', 'Foyda', 'Rasxod']}>
            {d.daily.map((x) => <tr key={x.day}><td>{x.day}</td><td>{money(x.revenue)}</td><td>{money(x.profit)}</td><td>{money(x.expenses)}</td></tr>)}
          </Table>
        ) : (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={d.daily} margin={{ top: 8, right: 16, left: 8 }}>
              <CartesianGrid stroke="#eee" vertical={false} />
              <XAxis dataKey="day" tickFormatter={(s: string) => `${s.slice(8)}.${s.slice(5, 7)}`} tick={{ fill: '#666', fontSize: 12 }} />
              <YAxis tickFormatter={short} width={72} tick={{ fill: '#666', fontSize: 12 }} />
              <Tooltip formatter={money} />
              <Legend itemSorter={null} formatter={(v) => <span className="legend-text">{v}</span>} />
              {([['revenue', 'Savdo'], ['profit', 'Foyda'], ['expenses', 'Rasxod']] as const).map(([key, name], i) => (
                <Line key={key} dataKey={key} name={name} type="linear" stroke={SERIES[[0, 2, 1][i]]} strokeWidth={2}
                  dot={d.daily.length > 31 ? false : { r: 4 }} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="two">
        <Share title="Sotilgan mahsulotlar ulushi" data={d.products} />
        <Share title="Rasxod turlari" data={d.expenseTypes} />
      </div>

      <div className="two">
        <div className="panel">
          <h3>Kam qolgan xomashyolar</h3>
          <Table head={['Xomashyo', 'Qoldiq', 'Minimal']} empty="Hammasi yetarli">
            {d.low.map((i) => (
              <tr key={i.id} className={i.status === 'out' ? 'bad' : 'warn'}>
                <td>{i.name}</td><td>{fmtQty(i.qty, i.unit)}{i.status === 'out' && ' (tugagan)'}</td><td>{fmtQty(i.min_qty, i.unit)}</td>
              </tr>
            ))}
          </Table>
        </div>
        <div className="panel">
          <h3>Bugun ({isoDate()})</h3>
          <Table head={['Mahsulot', 'Pishirilgan', 'Sotilgan', 'Qolgan']} empty="Bugun harakat yo'q">
            {d.today.map((t) => (
              <tr key={t.name}>
                <td>{t.name}</td>
                <td>{t.prep_type === 'oldindan' ? fmtSold(t.baked, t.sale_type) : '—'}</td>
                <td>{fmtSold(t.sold, t.sale_type)}</td>
                <td>{t.prep_type === 'oldindan' ? fmtSold(t.stock, t.sale_type) : '—'}</td>
              </tr>
            ))}
          </Table>
        </div>
      </div>
    </section>
  )
}

function Share({ title, data }: { title: string; data: { name: string; value: number }[] }) {
  // 6 tadan ko'p bo'lsa, qolganlari "Qolganlari"ga yig'iladi
  const rows = data.length > 6
    ? [...data.slice(0, 5), { name: 'Qolganlari', value: data.slice(5).reduce((s, r) => s + r.value, 0) }]
    : data
  const total = rows.reduce((s, r) => s + r.value, 0)
  const color = (i: number) => (rows[i].name === 'Qolganlari' ? OTHER : SERIES[i])
  return (
    <div className="panel">
      <h3>{title}</h3>
      {!total ? <p className="muted">Bu oraliqda ma'lumot yo'q</p> : (
        <div className="share">
          <ResponsiveContainer width={200} height={200}>
            <PieChart>
              <Pie data={rows} dataKey="value" nameKey="name" outerRadius={95} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                {rows.map((r, i) => <Cell key={r.name} fill={color(i)} />)}
              </Pie>
              <Tooltip formatter={money} />
            </PieChart>
          </ResponsiveContainer>
          <ul>
            {rows.map((r, i) => (
              <li key={r.name}>
                <i style={{ background: color(i) }} />{r.name}
                <b>{Math.round((r.value / total) * 100)}%</b><span>{fmtMoney(r.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
