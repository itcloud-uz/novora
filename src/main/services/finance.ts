import { all, check, get, isCount, isDate, now, run, tx, type DB } from '../db'
import { recipeNeeds, takeFromBatches } from './products'
import { buildLines, recordSale } from './sales'
import { consume, lowStock, restore, shortages } from './stock'
import { listDebts } from './debts'
import { fmtSold } from '../../shared/units'
import type {
  CancelledOrder, CashEntry, Dashboard, DebtInput, Expense, ExpenseInput, Journal, KitchenOrder, Order, OrderInput, Payment, Writeoff, WriteoffInput
} from '../../shared/types'

// ---------- Zakazlar ----------

export function createOrder(db: DB, o: OrderInput, userId: number): void {
  check(o.customer_name.trim(), 'Buyurtmachi ismini kiriting')
  check(o.phone.replace(/\D/g, '').length >= 7, 'Telefon raqamini kiriting')
  check(isDate(o.ready_date), "Tayyor bo'lish sanasini kiriting")
  check(o.method === 'naqd' || o.method === 'karta', "To'lov turini tanlang")
  const photo = o.photo ?? ''
  check(photo === '' || (photo.startsWith('data:image/jpeg;base64,') && photo.length < 700_000), "Rasm juda katta yoki noto'g'ri")
  check(!o.ready_time || /^\d{2}:\d{2}$/.test(o.ready_time), "Olib ketish vaqti noto'g'ri")
  tx(db, () => {
    const lines = buildLines(db, o.lines)
    const total = lines.reduce((s, l) => s + l.total, 0)
    check(Number.isSafeInteger(o.advance) && o.advance >= 0 && o.advance <= total, "Avans summadan katta bo'lmasin")
    const time = now()
    const id = run(db, "INSERT INTO orders (customer_name, phone, total, advance, ready_date, status, created_at, user_id) VALUES (?,?,?,?,?,'yangi',?,?)",
      o.customer_name.trim(), o.phone.trim(), total, o.advance, o.ready_date, time, userId)
    run(db, 'UPDATE orders SET note = ?, ready_time = ?, address = ?, photo = ? WHERE id = ?',
      o.note?.trim() ?? '', o.ready_time ?? '', o.address?.trim() ?? '', photo, id)
    for (const l of lines) run(db, 'INSERT INTO order_items (order_id, product_id, qty, price) VALUES (?,?,?,?)', id, l.productId, l.qty, l.price)
    if (o.advance > 0) {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, order_id, created_at) VALUES ('kirim',?,?,'avans',?,?,?)",
        o.advance, o.method, `Zakaz №${id}: ${o.customer_name.trim()}`, id, time)
    }
  })
}

export function listOrders(db: DB): Order[] {
  return all<Order>(db, `SELECT o.id, o.customer_name, o.phone, o.total, o.advance, o.ready_date, o.status, o.created_at,
      o.note, o.ready_time, o.address, o.photo != '' AS has_photo, u.full_name AS user_name FROM orders o LEFT JOIN users u ON u.id = o.user_id
    ORDER BY o.status IN ('topshirildi','bekor'), o.ready_date, o.ready_time, o.id`).map((o) => ({
    ...o,
    items: all(db, `SELECT oi.product_id, p.name, p.sale_type, oi.qty, oi.price FROM order_items oi
      JOIN products p ON p.id = oi.product_id WHERE order_id = ?`, o.id)
  }))
}

export function orderPhoto(db: DB, id: number): string {
  return get<{ photo: string }>(db, 'SELECT photo FROM orders WHERE id = ?', id)?.photo ?? ''
}

function openOrder(db: DB, id: number): Order {
  const o = listOrders(db).find((x) => x.id === id)
  check(o && (o.status === 'yangi' || o.status === 'tayyorlanmoqda' || o.status === 'tayyor'), 'Ochiq zakaz topilmadi')
  return o
}

export function startOrder(db: DB, id: number): void {
  openOrder(db, id)
  run(db, "UPDATE orders SET status = 'tayyorlanmoqda' WHERE id = ?", id)
}

export function readyOrder(db: DB, id: number): void {
  openOrder(db, id)
  run(db, "UPDATE orders SET status = 'tayyor' WHERE id = ?", id)
}

/** Tayyor deb belgilangan zakazni yana tayyorlanmoqdaga qaytaradi. */
export function reopenOrder(db: DB, id: number): void {
  const o = openOrder(db, id)
  check(o.status === 'tayyor', 'Zakaz tayyor holatda emas')
  run(db, "UPDATE orders SET status = 'tayyorlanmoqda' WHERE id = ?", id)
}

/** Zakaz mahsulotlari uchun omborda nima yetmasligini aytadi (to'lov paytidagi qoidalar bilan bir xil). */
export function orderShortage(db: DB, items: { product_id: number; name: string; sale_type: Order['items'][number]['sale_type']; qty: number }[]): string[] {
  const needs = new Map<number, number>()
  const out: string[] = []
  for (const i of items) {
    const p = get<{ prep_type: string }>(db, 'SELECT prep_type FROM products WHERE id = ?', i.product_id)
    if (!p) continue
    if (p.prep_type === 'buyurtmada') recipeNeeds(db, i.product_id, i.qty, needs)
    else {
      const { stock } = get<{ stock: number }>(db, 'SELECT COALESCE(SUM(remaining_qty),0) AS stock FROM batches WHERE product_id = ?', i.product_id)!
      if (stock < i.qty) out.push(`${i.name}: tayyor qoldiq ${fmtSold(stock, i.sale_type)}, kerak ${fmtSold(i.qty, i.sale_type)}`)
    }
  }
  return [...out, ...shortages(db, needs)]
}

/** Oshxona ekrani: ochiq zakazlar, narxsiz. */
export function kitchenOrders(db: DB): KitchenOrder[] {
  return listOrders(db)
    .filter((o) => o.status === 'yangi' || o.status === 'tayyorlanmoqda' || o.status === 'tayyor')
    .sort((a, b) => (a.ready_date + a.ready_time).localeCompare(b.ready_date + b.ready_time) || a.id - b.id)
    .map((o) => ({
      id: o.id, customer_name: o.customer_name, ready_date: o.ready_date, ready_time: o.ready_time, note: o.note, created_at: o.created_at,
      status: o.status as KitchenOrder['status'], shortage: orderShortage(db, o.items), items: o.items.map((i) => ({ name: i.name, sale_type: i.sale_type, qty: i.qty }))
    }))
}

/** Topshirildi: zakaz sotuvga aylanadi, qolgan pul olinadi. */
export function deliverOrder(db: DB, id: number, payment: Payment, userId: number, debt?: DebtInput): number {
  return tx(db, () => {
    const o = openOrder(db, id)
    const lines = buildLines(db, o.items.map((i) => ({ productId: i.product_id, qty: i.qty })),
      new Map(o.items.map((i) => [i.product_id, i.price])))
    const saleId = recordSale(db, lines, payment, userId, debt, { id, advance: o.advance })
    run(db, "UPDATE orders SET status = 'topshirildi' WHERE id = ?", id)
    return saleId
  })
}

export function cancelOrder(db: DB, id: number, userId: number): void {
  tx(db, () => {
    openOrder(db, id)
    const time = now()
    for (const c of all<{ amount: number; method: string }>(db,
      "SELECT amount, method FROM cash_entries WHERE order_id = ? AND direction = 'kirim'", id)) {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, order_id, created_at) VALUES ('chiqim',?,?,'qaytarish',?,?,?)",
        c.amount, c.method, `Zakaz №${id} bekor qilindi`, id, time)
    }
    run(db, "UPDATE orders SET status = 'bekor', cancelled_at = ?, cancelled_by = ? WHERE id = ?", time, userId, id)
  })
}

/** Kun bo'yicha atmen qilingan buyurtmalar (bekor qilingan vaqti bo'yicha). */
export function listCancelledOrders(db: DB, from: string, to = from): CancelledOrder[] {
  return all<Omit<CancelledOrder, 'items'>>(db, `SELECT o.id, o.customer_name, o.total, COALESCE(o.cancelled_at, o.created_at) AS at, u.full_name AS user_name
    FROM orders o LEFT JOIN users u ON u.id = COALESCE(o.cancelled_by, o.user_id)
    WHERE o.status = 'bekor' AND substr(COALESCE(o.cancelled_at, o.created_at), 1, 10) BETWEEN ? AND ? ORDER BY at DESC, o.id DESC`, from, to).map((o) => ({
    ...o,
    items: all<CancelledOrder['items'][number]>(db, `SELECT p.name, p.sale_type, oi.qty FROM order_items oi
      JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`, o.id)
  }))
}

// ---------- Rasxodlar ----------

const CATEGORY: Record<string, string> = { oylik: 'Oylik', ijara: 'Ijara', kommunal: 'Kommunal', boshqa: 'Boshqa' }

export function addExpense(db: DB, e: ExpenseInput, userId: number): void {
  check(e.category in CATEGORY, 'Rasxod turini tanlang')
  check(isCount(e.amount), 'Summani kiriting')
  check(e.method === 'naqd' || e.method === 'karta', "To'lov turini tanlang")
  check(isDate(e.expense_date), 'Sanani kiriting')
  const employee = e.category === 'oylik' ? e.employee_id ?? null : null
  check(employee === null || get(db, 'SELECT 1 FROM users WHERE id = ?', employee), 'Xodim topilmadi')
  tx(db, () => {
    run(db, 'INSERT INTO expenses (category, amount, method, note, expense_date, user_id, employee_id) VALUES (?,?,?,?,?,?,?)',
      e.category, e.amount, e.method, e.note.trim(), e.expense_date, userId, employee)
    run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at) VALUES ('chiqim',?,?,'rasxod',?,?)",
      e.amount, e.method, `${CATEGORY[e.category]}${e.note.trim() ? ': ' + e.note.trim() : ''}`, `${e.expense_date} ${now().slice(11)}`)
  })
}

export function listExpenses(db: DB, from: string, to: string): Expense[] {
  return all<Expense>(db, `SELECT e.*, u.full_name AS user_name FROM expenses e LEFT JOIN users u ON u.id = e.user_id
    WHERE expense_date BETWEEN ? AND ? ORDER BY expense_date DESC, e.id DESC`, from, to)
}

export function cancelExpense(db: DB, id: number): void {
  tx(db, () => {
    const e = get<Expense>(db, 'SELECT * FROM expenses WHERE id = ?', id)
    check(e && !e.cancelled_at, 'Rasxod topilmadi')
    run(db, 'UPDATE expenses SET cancelled_at = ? WHERE id = ?', now(), id)
    run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at) VALUES ('kirim',?,?,'qaytarish',?,?)",
      e.amount, e.method, `Rasxod bekor qilindi: ${CATEGORY[e.category]}`, now())
  })
}

// ---------- Hisobdan chiqarish ----------

export function addWriteoff(db: DB, w: WriteoffInput, userId: number): void {
  check(isCount(w.qty), "Miqdor noldan katta bo'lsin")
  check(['ortiqcha', 'yaroqsiz', 'sotilmadi'].includes(w.reason), 'Sababini tanlang')
  check(w.kind === 'xomashyo' || w.kind === 'tayyor', "Tur noto'g'ri")
  tx(db, () => {
    const ing = w.kind === 'xomashyo'
    const rowId = run(db, 'INSERT INTO writeoffs (kind, ingredient_id, product_id, qty, value, reason, user_id, created_at) VALUES (?,?,?,?,0,?,?,?)',
      w.kind, ing ? w.id : null, ing ? null : w.id, w.qty, w.reason, userId, now())
    let value = 0
    if (ing) value = consume(db, w.id, w.qty, 'hisobdan chiqarish', 'writeoff', rowId, userId)
    else {
      for (const t of takeFromBatches(db, w.id, w.qty)) {
        run(db, 'INSERT INTO writeoff_batches (writeoff_id, batch_id, qty, cost) VALUES (?,?,?,?)', rowId, t.batchId, t.qty, t.cost)
        value += t.cost
      }
    }
    run(db, 'UPDATE writeoffs SET value = ? WHERE id = ?', value, rowId)
  })
}

export function cancelWriteoff(db: DB, id: number, userId: number): void {
  tx(db, () => {
    const w = get<{ kind: string; cancelled_at: string | null }>(db, 'SELECT * FROM writeoffs WHERE id = ?', id)
    check(w && !w.cancelled_at, 'Yozuv topilmadi yoki allaqachon bekor qilingan')
    if (w.kind === 'xomashyo') restore(db, 'writeoff', id, userId)
    else {
      const rows = all<{ batch_id: number; qty: number; cost: number }>(db, 'SELECT * FROM writeoff_batches WHERE writeoff_id = ?', id)
      check(rows.length, "Bu eski yozuvni bekor qilib bo'lmaydi")
      for (const r of rows) {
        run(db, 'UPDATE batches SET remaining_qty = remaining_qty + ?, remaining_cost = remaining_cost + ? WHERE id = ?', r.qty, r.cost, r.batch_id)
      }
    }
    run(db, 'UPDATE writeoffs SET cancelled_at = ? WHERE id = ?', now(), id)
  })
}

export function listWriteoffs(db: DB, from: string, to: string): Writeoff[] {
  return all<Writeoff>(db, `SELECT w.id, w.kind, w.qty, w.value, w.reason, w.created_at, w.cancelled_at, u.full_name AS user_name,
      COALESCE(i.name, p.name) AS name,
      COALESCE(i.unit, CASE p.sale_type WHEN 'vazn' THEN 'g' ELSE 'dona' END) AS unit
    FROM writeoffs w LEFT JOIN ingredients i ON i.id = w.ingredient_id LEFT JOIN products p ON p.id = w.product_id
      LEFT JOIN users u ON u.id = w.user_id
    WHERE substr(w.created_at,1,10) BETWEEN ? AND ? ORDER BY w.id DESC`, from, to)
}

// ---------- Kirim-chiqim jurnali ----------

export function journal(db: DB, from: string, to: string, group: 'day' | 'month'): Journal {
  const len = group === 'month' ? 7 : 10
  const where = 'WHERE substr(created_at,1,10) BETWEEN ? AND ?'
  const periods = all<{ period: string; income: number; outcome: number }>(db, `
    SELECT substr(created_at,1,${len}) AS period,
      SUM(CASE direction WHEN 'kirim' THEN amount ELSE 0 END) AS income,
      SUM(CASE direction WHEN 'chiqim' THEN amount ELSE 0 END) AS outcome
    FROM cash_entries ${where} GROUP BY period ORDER BY period DESC`, from, to)
  const { balance } = get<{ balance: number }>(db,
    "SELECT COALESCE(SUM(CASE direction WHEN 'kirim' THEN amount ELSE -amount END),0) AS balance FROM cash_entries")!
  return {
    // Qoldiq butun tarix bo'yicha hisoblanib, keyin davr ajratiladi
    entries: all<CashEntry>(db, `SELECT *,
        (SELECT name FROM suppliers WHERE id = c.supplier_id) AS supplier_name,
        (SELECT u.full_name FROM cash_log l JOIN users u ON u.id = l.user_id WHERE l.entry_id = c.id AND l.action = 'qoshildi') AS user_name,
        (SELECT COUNT(*) FROM cash_log l WHERE l.entry_id = c.id AND l.action = 'tahrirlandi') AS edits
      FROM (SELECT *, SUM(CASE direction WHEN 'kirim' THEN amount ELSE -amount END)
        OVER (PARTITION BY method ORDER BY created_at, id) AS account_balance FROM cash_entries) c
      ${where} ORDER BY created_at DESC, id DESC LIMIT 1000`, from, to),
    periods,
    income: periods.reduce((s, p) => s + p.income, 0),
    outcome: periods.reduce((s, p) => s + p.outcome, 0),
    balance
  }
}

// ---------- Dashboard ----------

export function dashboard(db: DB, from: string, to: string): Dashboard {
  check(isDate(from) && isDate(to) && from <= to, "Sana oralig'i noto'g'ri")
  const days = new Map<string, { day: string; revenue: number; cost: number; expenses: number }>()
  for (let d = new Date(`${from}T12:00:00`); now(d).slice(0, 10) <= to; d.setDate(d.getDate() + 1)) {
    const day = now(d).slice(0, 10)
    days.set(day, { day, revenue: 0, cost: 0, expenses: 0 })
    check(days.size <= 1100, 'Oraliq 3 yildan oshmasin')
  }
  for (const r of all<{ day: string; revenue: number; cost: number }>(db, `SELECT substr(created_at,1,10) AS day, SUM(total) AS revenue,
    SUM(cost_total) AS cost FROM sales WHERE cancelled_at IS NULL AND substr(created_at,1,10) BETWEEN ? AND ? GROUP BY day`, from, to)) {
    Object.assign(days.get(r.day)!, r)
  }
  const expenseRows = all<{ day: string; name: string; value: number }>(db, `
    SELECT expense_date AS day, category AS name, amount AS value FROM expenses WHERE cancelled_at IS NULL AND expense_date BETWEEN ?1 AND ?2
    UNION ALL
    SELECT substr(created_at,1,10), 'writeoff', value FROM writeoffs WHERE cancelled_at IS NULL AND substr(created_at,1,10) BETWEEN ?1 AND ?2
    UNION ALL
    SELECT substr(created_at,1,10), category, amount FROM cash_entries WHERE source = 'qolda' AND direction = 'chiqim'
      AND category IN ('ijara','kommunal','oylik') AND cancelled_at IS NULL AND substr(created_at,1,10) BETWEEN ?1 AND ?2`, from, to)
  const types = new Map<string, number>()
  for (const e of expenseRows) {
    days.get(e.day)!.expenses += e.value
    const name = CATEGORY[e.name] ?? 'Hisobdan chiqarish'
    types.set(name, (types.get(name) ?? 0) + e.value)
  }
  const rows = [...days.values()]
  const sum = (k: 'revenue' | 'cost' | 'expenses') => rows.reduce((s, d) => s + d[k], 0)
  const revenue = sum('revenue'), cost = sum('cost'), expenses = sum('expenses')
  return {
    revenue, cost, expenses, profit: revenue - cost - expenses,
    debt: listDebts(db).filter((d) => d.status === 'ochiq').reduce((s, d) => s + d.remaining, 0),
    daily: rows.map((d) => ({ day: d.day, revenue: d.revenue, expenses: d.expenses, profit: d.revenue - d.cost - d.expenses })),
    products: all(db, `SELECT i.name, SUM(i.total) AS value FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.cancelled_at IS NULL AND substr(s.created_at,1,10) BETWEEN ? AND ? GROUP BY i.product_id ORDER BY value DESC`, from, to),
    expenseTypes: [...types].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    low: lowStock(db),
    today: all(db, `SELECT * FROM (SELECT p.name, p.sale_type, p.prep_type,
        (SELECT COALESCE(SUM(qty),0) FROM batches WHERE product_id = p.id AND cancelled_at IS NULL AND substr(created_at,1,10) = ?1) AS baked,
        (SELECT COALESCE(SUM(i.qty),0) FROM sale_items i JOIN sales s ON s.id = i.sale_id
          WHERE i.product_id = p.id AND s.cancelled_at IS NULL AND substr(s.created_at,1,10) = ?1) AS sold,
        (SELECT COALESCE(SUM(remaining_qty),0) FROM batches WHERE product_id = p.id) AS stock
      FROM products p WHERE archived = 0) WHERE baked > 0 OR sold > 0 OR stock > 0 ORDER BY name`, now().slice(0, 10))
  }
}
