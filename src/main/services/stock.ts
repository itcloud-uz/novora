import { all, check, get, isAmount, isCount, now, run, tx, type DB } from '../db'
import type { PayMethod, LastPurchase, PurchaseRow, Ingredient, Movement, PurchaseInput } from '../../shared/types'
import { baseOf, factor, fmtQty, toBase, type BaseUnit, type InputUnit } from '../../shared/units'

export function listIngredients(db: DB): Ingredient[] {
  return all<Ingredient>(db, `
    SELECT i.*, (SELECT MAX(created_at) FROM purchases WHERE ingredient_id = i.id) AS last_purchase,
      CASE WHEN qty = 0 THEN 'out' WHEN qty <= min_qty THEN 'low' ELSE 'ok' END AS status
    FROM ingredients i WHERE archived = 0 ORDER BY name`)
}

export const lowStock = (db: DB) => listIngredients(db).filter((i) => i.status !== 'ok')

/** Xomashyo kirimi. Shu nomdagi mahsulot bo'lsa, qoldig'iga qo'shiladi. */
export function addPurchase(db: DB, p: PurchaseInput, userId: number): void {
  const name = p.name.trim()
  check(name, 'Mahsulot nomini kiriting')
  const unit = baseOf(p.unit)
  const qty = toBase(p.qty, p.unit)
  check(isCount(qty), "Miqdor noldan katta bo'lsin")
  check(isAmount(p.price), "Narx noto'g'ri")
  check(p.method === 'naqd' || p.method === 'karta' || p.method === 'nasiya', "To'lov turini tanlang")
  const supplier = p.supplier_id ? get<{ name: string }>(db, 'SELECT name FROM suppliers WHERE id = ? AND archived = 0', p.supplier_id) : undefined
  check(!p.supplier_id || supplier, "Ta'minotchi topilmadi")
  check(p.method !== 'nasiya' || supplier, "Nasiyaga olish uchun ta'minotchini tanlang")
  const total = p.priceMode === 'total' ? p.price : Math.round((p.price * qty) / factor(p.unit))
  const min = p.min === undefined ? undefined : toBase(p.min, p.unit)
  check(min === undefined || isAmount(min), "Minimal chegara noto'g'ri")
  tx(db, () => {
    const time = now()
    const found = listIngredients(db).find((i) => i.name.toLowerCase() === name.toLowerCase())
    check(!found || found.unit === unit, `"${name}" omborda ${found?.unit} o'lchovida yuritiladi`)
    const id = found?.id ?? run(db, 'INSERT INTO ingredients (name, unit, created_at) VALUES (?,?,?)', name, unit, time)
    run(db, 'UPDATE ingredients SET qty = qty + ?, stock_value = stock_value + ?, min_qty = COALESCE(?, min_qty) WHERE id = ?',
      qty, total, min ?? null, id)
    const pid = run(db, 'INSERT INTO purchases (ingredient_id, qty, total_cost, user_id, created_at, method, supplier_id) VALUES (?,?,?,?,?,?,?)',
      id, qty, total, userId, time, p.method, p.supplier_id || null)
    move(db, id, qty, total, 'xarid', 'purchase', pid, userId)
    // Nasiyaga olingan bo'lsa, pul keyin Ta'minotchilar bo'limida to'lanadi
    if (total > 0 && p.method !== 'nasiya') {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at, purchase_id) VALUES ('chiqim',?,?,'xarid',?,?,?)",
        total, p.method, `${name}: ${fmtQty(qty, unit)}${supplier ? ` (${supplier.name})` : ''}`, time, pid)
    }
  })
}

export function updateIngredient(db: DB, id: number, name: string, min: number): void {
  check(name.trim(), 'Nomini kiriting')
  check(isAmount(min), "Minimal chegara noto'g'ri")
  check(!listIngredients(db).some((i) => i.id !== id && i.name.toLowerCase() === name.trim().toLowerCase()), 'Bunday nom bor')
  run(db, 'UPDATE ingredients SET name = ?, min_qty = ? WHERE id = ?', name.trim(), min, id)
}

export function archiveIngredient(db: DB, id: number): void {
  const used = get<{ name: string }>(db, `SELECT p.name FROM recipe_items r JOIN products p ON p.id = r.product_id
    WHERE r.ingredient_id = ? AND p.archived = 0`, id)
  check(!used, `Bu xomashyo "${used?.name}" retseptida ishlatiladi`)
  const row = get<{ qty: number }>(db, 'SELECT qty FROM ingredients WHERE id = ?', id)
  check(row && row.qty === 0, "Qoldig'i bor xomashyoni o'chirib bo'lmaydi. Avval hisobdan chiqaring")
  run(db, 'UPDATE ingredients SET archived = 1 WHERE id = ?', id)
}

export function movements(db: DB, id: number): Movement[] {
  return all<Movement>(db, `SELECT m.id, m.qty, m.value, m.reason, m.created_at, u.full_name AS user_name, p.id AS purchase_id
    FROM stock_movements m LEFT JOIN users u ON u.id = m.user_id
      LEFT JOIN purchases p ON m.reason = 'xarid' AND m.ref_type = 'purchase' AND p.id = m.ref_id AND p.cancelled_at IS NULL
    WHERE m.ingredient_id = ? ORDER BY m.id DESC LIMIT 200`, id)
}

/** Barcha xaridlar (kirimlar) tarixi, yangisi tepada. */
export function purchaseHistory(db: DB, from: string, to: string): PurchaseRow[] {
  return all<PurchaseRow>(db, `SELECT p.id, p.created_at, i.name, i.unit, p.qty, p.total_cost, p.method, p.cancelled_at,
      s.name AS supplier_name, u.full_name AS user_name
    FROM purchases p JOIN ingredients i ON i.id = p.ingredient_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id
    WHERE substr(p.created_at, 1, 10) BETWEEN ? AND ? ORDER BY p.created_at DESC, p.id DESC LIMIT 1000`, from, to)
}

/** Tahrirlash oynasi uchun oxirgi bekor qilinmagan kirim. */
export function lastPurchase(db: DB, ingredientId: number): LastPurchase | null {
  return get<LastPurchase>(db, `SELECT id, qty, total_cost, method, supplier_id, created_at FROM purchases
    WHERE ingredient_id = ? AND cancelled_at IS NULL ORDER BY id DESC LIMIT 1`, ingredientId) ?? null
}

/** Xato kiritilgan kirimni bekor qiladi: qoldiq, qiymat va pul qaytadi. */
export function cancelPurchase(db: DB, id: number, userId: number): void {
  tx(db, () => {
    const p = get<{ ingredient_id: number; qty: number; total_cost: number; method: string; cancelled_at: string | null }>(db,
      'SELECT * FROM purchases WHERE id = ?', id)
    check(p && !p.cancelled_at, 'Kirim topilmadi yoki allaqachon bekor qilingan')
    const i = get<{ qty: number; stock_value: number; unit: BaseUnit }>(db, 'SELECT * FROM ingredients WHERE id = ?', p.ingredient_id)!
    check(i.qty >= p.qty, `Bu kirimning bir qismi ishlatilgan: omborda ${fmtQty(i.qty, i.unit)} qolgan, bekor qilinadigani ${fmtQty(p.qty, i.unit)}`)
    // Qoldiq nolga tushsa, qiymat ham nolga tushadi
    const value = i.qty === p.qty ? i.stock_value : Math.min(i.stock_value, p.total_cost)
    run(db, 'UPDATE ingredients SET qty = qty - ?, stock_value = stock_value - ? WHERE id = ?', p.qty, value, p.ingredient_id)
    move(db, p.ingredient_id, -p.qty, -value, 'bekor', 'purchase', id, userId)
    run(db, 'UPDATE purchases SET cancelled_at = ? WHERE id = ?', now(), id)
    if (p.total_cost > 0 && p.method !== 'nasiya') {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at, purchase_id) VALUES ('kirim',?,?,'qaytarish','Kirim bekor qilindi',?,?)",
        p.total_cost, p.method, now(), id)
    }
  })
}

/** Xato yozilgan kirimni tuzatadi (miqdor, narx, ta'minotchi, to'lov). Qoldiq, qiymat va kassa yozuvi shunga moslanadi. */
export function updatePurchase(db: DB, id: number, qtyIn: number, unit: InputUnit, price: number,
  extra: { priceMode?: 'unit' | 'total'; supplier_id?: number | null; method?: PayMethod | 'nasiya' } = {}): void {
  const qty = toBase(qtyIn, unit)
  check(isCount(qty), "Miqdor noldan katta bo'lsin")
  check(isAmount(price), "Narx noto'g'ri")
  const total = extra.priceMode === 'total' ? price : Math.round((price * qty) / factor(unit))
  tx(db, () => {
    const p = get<{ ingredient_id: number; qty: number; total_cost: number; method: string; created_at: string; cancelled_at: string | null; supplier_id: number | null }>(db,
      'SELECT * FROM purchases WHERE id = ?', id)
    check(p && !p.cancelled_at, 'Kirim topilmadi yoki bekor qilingan')
    const i = get<{ name: string; qty: number; stock_value: number; unit: BaseUnit }>(db, 'SELECT * FROM ingredients WHERE id = ?', p.ingredient_id)!
    check(baseOf(unit) === i.unit, "O'lchov birligi mos emas")
    const left = i.qty + qty - p.qty
    check(left >= 0, `Bu kirimning bir qismi ishlatilgan: miqdorni ${fmtQty(p.qty - i.qty, i.unit)} dan kam qilib bo'lmaydi`)
    const value = left === 0 ? 0 : Math.max(0, i.stock_value + total - p.total_cost)
    run(db, 'UPDATE ingredients SET qty = ?, stock_value = ? WHERE id = ?', left, value, p.ingredient_id)
    const supplierId = extra.supplier_id === undefined ? p.supplier_id : extra.supplier_id
    const method = extra.method ?? p.method
    const supplier = supplierId ? get<{ name: string }>(db, 'SELECT name FROM suppliers WHERE id = ?', supplierId) : undefined
    check(!supplierId || supplier, "Ta'minotchi topilmadi")
    check(method === 'naqd' || method === 'karta' || method === 'nasiya', "To'lov turini tanlang")
    check(method !== 'nasiya' || supplier, "Nasiya uchun ta'minotchini tanlang")
    run(db, 'UPDATE purchases SET qty = ?, total_cost = ?, method = ?, supplier_id = ? WHERE id = ?', qty, total, method, supplierId, id)
    run(db, "UPDATE stock_movements SET qty = ?, value = ? WHERE reason = 'xarid' AND ref_type = 'purchase' AND ref_id = ?", qty, total, id)
    const note = `${i.name}: ${fmtQty(qty, i.unit)}${supplier ? ` (${supplier.name})` : ''}`
    const entry = get<{ id: number }>(db, `SELECT id FROM cash_entries WHERE source = 'xarid'
      AND (purchase_id = ? OR (purchase_id IS NULL AND created_at = ? AND amount = ?))`, id, p.created_at, p.total_cost)
    if (entry && (method === 'nasiya' || total === 0)) run(db, 'DELETE FROM cash_entries WHERE id = ?', entry.id)
    else if (entry) run(db, 'UPDATE cash_entries SET amount = ?, method = ?, note = ? WHERE id = ?', total, method, note, entry.id)
    // Kassa yozuvi yo'q kirim (masalan, hisob 0 qilingan) tahrirlanganda pul qaytadan yozilmaydi
    else if (method !== 'nasiya' && total > 0 && (p.method === 'nasiya' || p.total_cost === 0)) {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at, purchase_id) VALUES ('chiqim',?,?,'xarid',?,?,?)",
        total, method, note, p.created_at, id)
    }
  })
}

export function move(db: DB, ingredientId: number, qty: number, value: number, reason: string, refType: string, refId: number, userId: number): void {
  run(db, `INSERT INTO stock_movements (ingredient_id, qty, value, reason, ref_type, ref_id, user_id, created_at)
    VALUES (?,?,?,?,?,?,?,?)`, ingredientId, qty, value, reason, refType, refId, userId, now())
}

/** Yetmayotgan xomashyolar ro'yxati. Bo'sh bo'lsa, hammasi yetarli. */
export function shortages(db: DB, needs: Map<number, number>): string[] {
  const out: string[] = []
  for (const [id, need] of needs) {
    const i = get<{ name: string; qty: number; unit: BaseUnit }>(db, 'SELECT name, qty, unit FROM ingredients WHERE id = ?', id)
    check(i, 'Xomashyo topilmadi')
    if (i.qty < need) out.push(`${i.name}: ${fmtQty(need - i.qty, i.unit)} yetmayapti (kerak ${fmtQty(need, i.unit)}, bor ${fmtQty(i.qty, i.unit)})`)
  }
  return out
}

/** O'rtacha narx bo'yicha ombordan ayiradi va ayirilgan qiymatni qaytaradi. */
export function consume(db: DB, id: number, qty: number, reason: string, refType: string, refId: number, userId: number): number {
  const i = get<{ qty: number; stock_value: number }>(db, 'SELECT qty, stock_value FROM ingredients WHERE id = ?', id)
  check(i && i.qty >= qty, 'Xomashyo yetarli emas')
  const value = qty === i.qty ? i.stock_value : Math.round((i.stock_value * qty) / i.qty)
  run(db, 'UPDATE ingredients SET qty = qty - ?, stock_value = stock_value - ? WHERE id = ?', qty, value, id)
  move(db, id, -qty, -value, reason, refType, refId, userId)
  return value
}

/** Bekor qilingan pishirish yoki sotuv xomashyosini omborga qaytaradi. */
export function restore(db: DB, refType: string, refId: number, userId: number): void {
  const rows = all<{ ingredient_id: number; qty: number; value: number }>(db,
    'SELECT ingredient_id, qty, value FROM stock_movements WHERE ref_type = ? AND ref_id = ? AND qty < 0', refType, refId)
  for (const r of rows) {
    run(db, 'UPDATE ingredients SET qty = qty - ?, stock_value = stock_value - ?, archived = 0 WHERE id = ?', r.qty, r.value, r.ingredient_id)
    move(db, r.ingredient_id, -r.qty, -r.value, 'bekor', refType, refId, userId)
  }
}
