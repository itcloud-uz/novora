// Ogohlantirishlar, xarid ro'yxati, mijozlar, davomat va kunlik hisobot.
import { all, check, get, now, run, today, tx, type DB } from '../db'
import { listDebts } from './debts'
import { dashboard, listOrders } from './finance'
import { listIngredients } from './stock'
import type { Alerts, Attendance, Customer, CustomerEvent, ShoppingRow } from '../../shared/types'
import { fmtMoney, fmtQty, fmtSold } from '../../shared/units'

function addDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return now(d).slice(0, 10)
}

export function alerts(db: DB): Alerts {
  const t = today()
  const expiring = all<Alerts['expiring'][number]>(db, `
    SELECT p.name, SUM(b.remaining_qty) AS qty, p.sale_type, date(b.created_at, '+' || p.shelf_days || ' days') AS expires
    FROM batches b JOIN products p ON p.id = b.product_id
    WHERE p.shelf_days > 0 AND b.remaining_qty > 0 AND date(b.created_at, '+' || p.shelf_days || ' days') <= ?
    GROUP BY p.id, expires ORDER BY expires`, addDays(1)).map((e) => ({ ...e, expired: e.expires <= t }))
  const open = listOrders(db).filter((o) => o.status === 'yangi' || o.status === 'tayyorlanmoqda' || o.status === 'tayyor')
  return { expiring, orders: { overdue: open.filter((o) => o.ready_date < t).length, today: open.filter((o) => o.ready_date === t).length } }
}

/** Sotib olish kerak bo'lganlar: chegaradan past yoki haftalik sarfga yetmaydiganlar. */
export function shoppingList(db: DB): ShoppingRow[] {
  const since = addDays(-6)
  return listIngredients(db).flatMap((i) => {
    const { used } = get<{ used: number }>(db, `SELECT COALESCE(-SUM(qty),0) AS used FROM stock_movements
      WHERE ingredient_id = ? AND qty < 0 AND reason IN ('pishirish','sotuv') AND substr(created_at,1,10) >= ?`, i.id, since)!
    const short = i.qty <= i.min_qty || i.qty < used
    // Maqsad: bir haftalik sarf ustiga minimal zaxira (kamida chegaraning ikki barobari)
    const buy = short ? Math.max(i.min_qty * 2 - i.qty, i.min_qty + used - i.qty, 0) : 0
    if (!buy) return []
    const last = get<{ qty: number; total_cost: number }>(db,
      'SELECT qty, total_cost FROM purchases WHERE ingredient_id = ? AND cancelled_at IS NULL ORDER BY id DESC LIMIT 1', i.id)
    return [{ name: i.name, unit: i.unit, qty: i.qty, min_qty: i.min_qty, used, buy, cost: last ? Math.round((last.total_cost / last.qty) * buy) : 0 }]
  })
}

/** Mijoz telefon raqamining oxirgi 9 raqami bilan aniqlanadi. */
const keyOf = (phone: string) => phone.replace(/\D/g, '').slice(-9)

interface Event extends CustomerEvent { key: string; name: string; phone: string; spent: number; debt: number; order: boolean }

function customerEvents(db: DB): Event[] {
  const orders = listOrders(db).filter((o) => o.status !== 'bekor').map((o) => ({
    key: keyOf(o.phone), name: o.customer_name, phone: o.phone, date: o.created_at, kind: 'Zakaz', amount: o.total,
    info: `${o.items.map((i) => `${i.name} ${fmtSold(i.qty, i.sale_type)}`).join(', ')} (${o.status})`,
    spent: o.status === 'topshirildi' ? o.total : 0, debt: 0, order: true
  }))
  const fromOrder = new Set(all<{ id: number }>(db, 'SELECT id FROM sales WHERE order_id IS NOT NULL').map((s) => s.id))
  const debts = listDebts(db).map((d) => ({
    key: keyOf(d.phone), name: `${d.first_name} ${d.last_name}`, phone: d.phone, date: d.created_at, kind: d.sale_id === null ? 'Qarz' : 'Nasiya', amount: d.total,
    info: `${d.items} · qolgan ${fmtMoney(d.remaining)}`,
    // Zakazdan tug'ilgan qarz summasi zakazda hisoblangan
    spent: d.sale_id === null || fromOrder.has(d.sale_id) ? 0 : d.total, debt: d.status === 'ochiq' ? d.remaining : 0, order: false
  }))
  return [...orders, ...debts].sort((a, b) => b.date.localeCompare(a.date))
}

export function customers(db: DB): Customer[] {
  const map = new Map<string, Customer>()
  for (const e of customerEvents(db)) {
    const c = map.get(e.key) ?? { key: e.key, name: e.name, phone: e.phone, orders: 0, spent: 0, debt: 0, last: e.date }
    c.orders += e.order ? 1 : 0
    c.spent += e.spent
    c.debt += e.debt
    map.set(e.key, c)
  }
  return [...map.values()].sort((a, b) => b.debt - a.debt || b.spent - a.spent)
}

export const customerHistory = (db: DB, key: string): CustomerEvent[] =>
  customerEvents(db).filter((e) => e.key === key).map(({ date, kind, amount, info }) => ({ date, kind, amount, info }))

// ---------- Davomat ----------

const openVisit = (db: DB, userId: number) =>
  get<{ id: number; came_at: string }>(db, 'SELECT id, came_at FROM attendance WHERE user_id = ? AND left_at IS NULL', userId)

/** Ish boshlandi: bugungi ochiq yozuv bo'lmasa, yangisi yoziladi. */
export function startVisit(db: DB, userId: number): void {
  tx(db, () => {
    const open = openVisit(db, userId)
    if (open?.came_at.slice(0, 10) === today()) return
    // Kechagi tugatilmagan yozuv vaqtga qo'shilmaydi
    if (open) run(db, 'UPDATE attendance SET left_at = came_at WHERE id = ?', open.id)
    run(db, "INSERT INTO attendance (user_id, came_at, rate) SELECT id, ?, CASE WHEN pay_type = 'soat' THEN hour_rate ELSE 0 END FROM users WHERE id = ?",
      now(), userId)
  })
}

export function endVisit(db: DB, userId: number): void {
  const open = openVisit(db, userId)
  if (open) run(db, 'UPDATE attendance SET left_at = ? WHERE id = ?', now(), open.id)
}

export function listAttendance(db: DB, from: string, to: string): Attendance[] {
  return all<Attendance>(db, `SELECT a.id, u.full_name AS user_name, a.came_at, a.left_at FROM attendance a
    JOIN users u ON u.id = a.user_id WHERE substr(a.came_at,1,10) BETWEEN ? AND ? ORDER BY a.id DESC`, from, to)
}

// ---------- Kunlik hisobot (Telegram) ----------

export function dailyReport(db: DB, shop: string): string {
  const t = today()
  check(t, 'Sana topilmadi')
  const d = dashboard(db, t, t)
  const { n } = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM sales WHERE cancelled_at IS NULL AND substr(created_at,1,10) = ?', t)!
  const a = alerts(db)
  const lines = [
    `${shop}: ${t} kunlik hisobot`, '',
    `Savdo: ${fmtMoney(d.revenue)} (${n} ta chek)`,
    `Tannarx: ${fmtMoney(d.cost)}`,
    `Rasxod: ${fmtMoney(d.expenses)}`,
    `Sof foyda: ${fmtMoney(d.profit)}`,
    `Jami qarzdorlik: ${fmtMoney(d.debt)}`
  ]
  const shortage = get<{ v: number | null }>(db, 'SELECT SUM(counted - expected) AS v FROM shifts WHERE closed_at IS NOT NULL AND substr(closed_at,1,10) = ?', t)!.v
  if (shortage !== null) lines.push(shortage === 0 ? 'Kassa: mos keldi' : `Kassa: ${shortage < 0 ? 'kamomad' : 'ortiqcha'} ${fmtMoney(Math.abs(shortage))}`)
  if (d.low.length) lines.push('', 'Kam qolgan:', ...d.low.map((i) => `- ${i.name}: ${fmtQty(i.qty, i.unit)}`))
  if (a.expiring.length) lines.push('', 'Muddati tugayotgan:', ...a.expiring.map((e) => `- ${e.name}: ${fmtSold(e.qty, e.sale_type)} (${e.expires})`))
  const tomorrow = listOrders(db).filter((o) => o.ready_date === addDays(1) && (o.status === 'yangi' || o.status === 'tayyorlanmoqda' || o.status === 'tayyor'))
  if (tomorrow.length) lines.push('', 'Ertangi zakazlar:', ...tomorrow.map((o) => `- ${o.ready_time} ${o.customer_name}, ${o.phone}`))
  return lines.join('\n')
}
