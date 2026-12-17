import { all, check, get, isAmount, isCount, isDate, now, run, today, tx, type DB } from '../db'
import { recipeNeeds, takeFromBatches } from './products'
import { consume, restore, shortages } from './stock'
import type { CartLine, DebtInput, Payment, Sale, SaleInput, SaleItem, SaleKind, SaleType } from '../../shared/types'
import { fmtSold, lineTotal } from '../../shared/units'

interface Line { productId: number; name: string; sale_type: SaleType; prep_type: string; qty: number; price: number; total: number }

/** Savatni tekshiradi. prices berilsa (zakaz), o'sha paytdagi narx olinadi. */
export function buildLines(db: DB, lines: CartLine[], prices?: Map<number, number>): Line[] {
  check(lines.length > 0, "Savat bo'sh")
  const merged = new Map<number, number>()
  for (const l of lines) {
    check(isCount(l.qty), "Miqdor noldan katta bo'lsin")
    merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.qty)
  }
  return [...merged].map(([productId, qty]) => {
    const p = get<{ name: string; price: number; sale_type: SaleType; prep_type: string; archived: number }>(db,
      'SELECT * FROM products WHERE id = ?', productId)
    check(p && !p.archived, 'Mahsulot topilmadi')
    const price = prices?.get(productId) ?? p.price
    return { productId, name: p.name, sale_type: p.sale_type, prep_type: p.prep_type, qty, price, total: lineTotal(price, qty, p.sale_type) }
  })
}

function checkDebtInput(d: DebtInput | undefined, due: number): asserts d is DebtInput {
  check(d, "Qarzdor ma'lumotlarini kiriting")
  check(d.first_name.trim() && d.last_name.trim(), 'Ism va familiyani kiriting')
  check(d.phone.replace(/\D/g, '').length >= 7, 'Telefon raqamini kiriting')
  check(isAmount(d.advance) && d.advance < due, "Avans qarz summasidan kam bo'lsin")
  check(d.advance_method === 'naqd' || d.advance_method === 'karta', "Avans to'lov turini tanlang")
  check(isDate(d.due_date) && d.due_date >= today(), "Qarzni yopish sanasi bugundan oldin bo'lmasin")
}

/** Sotuvni yozadi (tranzaksiya ichida chaqiriladi). order: zakaz avansi oldin olingan. */
export function recordSale(db: DB, lines: Line[], payment: Payment, userId: number, debt?: DebtInput,
  order?: { id: number; advance: number }, extra: { discount?: number; card?: number; kind?: SaleKind; phone?: string; address?: string; fee?: number } = {}): number {
  const subtotal = lines.reduce((s, l) => s + l.total, 0)
  const discount = extra.discount ?? 0
  check(isAmount(discount) && discount < subtotal, "Chegirma summadan kam bo'lsin")
  const kind: SaleKind = extra.kind ?? 'zal'
  check(kind === 'zal' || kind === 'yetkazish', "Sotuv turi noto'g'ri")
  const phone = kind === 'yetkazish' ? (extra.phone ?? '').trim() : ''
  const address = kind === 'yetkazish' ? (extra.address ?? '').trim() : ''
  const fee = kind === 'yetkazish' ? extra.fee ?? 0 : 0
  check(isAmount(fee), "Yetkazish haqi noto'g'ri")
  if (kind === 'yetkazish') {
    check(phone.replace(/\D/g, '').length >= 7, 'Yetkazish uchun telefon raqamini kiriting')
    check(address, 'Yetkazish manzilini kiriting')
  }
  // Yetkazish haqi jami summaga qo'shiladi
  const total = subtotal - discount + fee
  const prepaid = order?.advance ?? 0
  const due = total - prepaid
  check(due >= 0, 'Avans summadan katta')
  if (payment === 'nasiya') checkDebtInput(debt, due)
  else if (payment === 'aralash') check(isCount(extra.card) && extra.card! < due, "Kartadan olinadigan qism jami summadan kam bo'lsin")
  else check(payment === 'naqd' || payment === 'karta', "To'lov turini tanlang")

  const needs = new Map<number, number>()
  const missing: string[] = []
  for (const l of lines) {
    if (l.prep_type === 'buyurtmada') recipeNeeds(db, l.productId, l.qty, needs)
    else {
      const { stock } = get<{ stock: number }>(db, 'SELECT COALESCE(SUM(remaining_qty),0) AS stock FROM batches WHERE product_id = ?', l.productId)!
      if (stock < l.qty) missing.push(`${l.name}: tayyor qoldiq ${fmtSold(stock, l.sale_type)}, so'ralgan ${fmtSold(l.qty, l.sale_type)}`)
    }
  }
  missing.push(...shortages(db, needs))
  check(missing.length === 0, `Qoldiq yetarli emas:\n${missing.join('\n')}`)

  const time = now()
  const paidNow = payment === 'nasiya' ? debt!.advance : due
  // Aralash to'lov bazada 'naqd' + card_amount sifatida saqlanadi
  const card = payment === 'aralash' ? extra.card! : payment === 'karta' ? paidNow : 0
  const saleId = run(db, `INSERT INTO sales (total, paid, payment, order_id, user_id, created_at, discount, card_amount, kind, contact_phone, address, delivery_fee, staff_percent, staff_item)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, COALESCE((SELECT percent FROM users WHERE id = ? AND pay_type = 'foiz'), 0),
      COALESCE((SELECT item_rate FROM users WHERE id = ? AND pay_type = 'dona'), 0))`,
    total, prepaid + paidNow, payment === 'aralash' ? 'naqd' : payment, order?.id ?? null, userId, time, discount, card, kind, phone, address, fee, userId, userId)
  let costTotal = 0
  for (const l of lines) {
    const itemId = run(db, 'INSERT INTO sale_items (sale_id, product_id, name, sale_type, qty, price, total, cost) VALUES (?,?,?,?,?,?,?,0)',
      saleId, l.productId, l.name, l.sale_type, l.qty, l.price, l.total)
    let cost = 0
    if (l.prep_type === 'oldindan') {
      for (const t of takeFromBatches(db, l.productId, l.qty)) {
        run(db, 'INSERT INTO sale_item_batches (sale_item_id, batch_id, qty, cost) VALUES (?,?,?,?)', itemId, t.batchId, t.qty, t.cost)
        cost += t.cost
      }
    } else {
      for (const [ing, need] of recipeNeeds(db, l.productId, l.qty)) cost += consume(db, ing, need, 'sotuv', 'sale', saleId, userId)
    }
    run(db, 'UPDATE sale_items SET cost = ? WHERE id = ?', cost, itemId)
    costTotal += cost
  }
  run(db, 'UPDATE sales SET cost_total = ? WHERE id = ?', costTotal, saleId)
  if (order) run(db, 'UPDATE cash_entries SET sale_id = ? WHERE order_id = ?', saleId, order.id)
  const received: [number, string][] = payment === 'aralash' ? [[paidNow - extra.card!, 'naqd'], [extra.card!, 'karta']]
    : [[paidNow, payment === 'nasiya' ? debt!.advance_method : payment]]
  for (const [amount, method] of received) {
    if (amount > 0) {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, sale_id, created_at) VALUES ('kirim',?,?,?,?,?,?)",
        amount, method, payment === 'nasiya' ? 'avans' : 'sotuv', `Chek №${saleId}`, saleId, time)
    }
  }
  if (payment === 'nasiya') {
    run(db, `INSERT INTO debts (sale_id, first_name, last_name, phone, total, advance, due_date, status, created_at, user_id)
      VALUES (?,?,?,?,?,?,?,'ochiq',?,?)`, saleId, debt!.first_name.trim(), debt!.last_name.trim(), debt!.phone.trim(),
      total, prepaid + paidNow, debt!.due_date, time, userId)
  }
  return saleId
}

/** maxDiscount: xodim bera oladigan eng katta chegirma (foizda). */
export function createSale(db: DB, input: SaleInput, userId: number, maxDiscount = 100): Sale {
  const id = tx(db, () => {
    const lines = buildLines(db, input.lines)
    const limit = Math.floor(lines.reduce((s, l) => s + l.total, 0) * maxDiscount / 100)
    check((input.discount ?? 0) <= limit, `Chegirma ${maxDiscount}% dan oshmasin`)
    return recordSale(db, lines, input.payment, userId, input.debt, undefined, input)
  })
  return getSale(db, id)
}

const SALE = `SELECT s.id, s.total, s.paid, s.discount, s.card_amount, s.kind, s.contact_phone AS phone, s.address, s.delivery_fee,
  CASE WHEN s.payment = 'naqd' AND s.card_amount > 0 THEN 'aralash' ELSE s.payment END AS payment, s.created_at, s.cancelled_at, u.full_name AS user_name,
  d.first_name || ' ' || d.last_name AS customer, d.due_date
  FROM sales s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN debts d ON d.sale_id = s.id`

const withItems = (db: DB, s: Sale): Sale => ({
  ...s, items: all<SaleItem>(db, 'SELECT product_id, name, sale_type, qty, price, total FROM sale_items WHERE sale_id = ?', s.id)
})

export function getSale(db: DB, id: number): Sale {
  const s = get<Sale>(db, `${SALE} WHERE s.id = ?`, id)
  check(s, 'Sotuv topilmadi')
  return withItems(db, s)
}

export function listSales(db: DB, from: string, to = from): Sale[] {
  return all<Sale>(db, `${SALE} WHERE substr(s.created_at,1,10) BETWEEN ? AND ? ORDER BY s.id DESC`, from, to).map((s) => withItems(db, s))
}

export function cancelSale(db: DB, id: number, userId: number): void {
  tx(db, () => {
    const s = get<{ cancelled_at: string | null; order_id: number | null }>(db, 'SELECT * FROM sales WHERE id = ?', id)
    check(s && !s.cancelled_at, 'Sotuv topilmadi yoki allaqachon bekor qilingan')
    for (const r of all<{ batch_id: number; qty: number; cost: number }>(db,
      'SELECT b.batch_id, b.qty, b.cost FROM sale_item_batches b JOIN sale_items i ON i.id = b.sale_item_id WHERE i.sale_id = ?', id)) {
      run(db, 'UPDATE batches SET remaining_qty = remaining_qty + ?, remaining_cost = remaining_cost + ? WHERE id = ?', r.qty, r.cost, r.batch_id)
    }
    restore(db, 'sale', id, userId)
    const time = now()
    // Olingan pul (naqd va karta alohida) qaytariladi
    for (const m of all<{ method: string; amount: number }>(db,
      "SELECT method, SUM(CASE direction WHEN 'kirim' THEN amount ELSE -amount END) AS amount FROM cash_entries WHERE sale_id = ? GROUP BY method", id)) {
      if (m.amount > 0) {
        run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, sale_id, created_at) VALUES ('chiqim',?,?,'qaytarish',?,?,?)",
          m.amount, m.method, `Chek №${id} bekor qilindi`, id, time)
      }
    }
    run(db, "UPDATE debts SET status = 'bekor' WHERE sale_id = ?", id)
    if (s.order_id) run(db, "UPDATE orders SET status = 'bekor' WHERE id = ?", s.order_id)
    run(db, 'UPDATE sales SET cancelled_at = ?, cancelled_by = ? WHERE id = ?', time, userId, id)
  })
}
