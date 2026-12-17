import { all, check, get, isAmount, isCount, now, run, today, tx, type DB } from '../db'
import { consume, restore, shortages } from './stock'
import type { Batch, CatalogItem, KitchenProduct, Product, ProductInput, RecipeItem } from '../../shared/types'

const STOCK = '(SELECT COALESCE(SUM(remaining_qty),0) FROM batches WHERE product_id = p.id AND cancelled_at IS NULL)'

export function listProducts(db: DB): Product[] {
  const items = all<RecipeItem & { product_id: number; stock_qty: number; stock_value: number; last_qty: number | null; last_cost: number | null }>(db, `
    SELECT r.product_id, r.ingredient_id, r.qty, i.name, i.unit, i.qty AS stock_qty, i.stock_value,
      (SELECT qty FROM purchases WHERE ingredient_id = i.id ORDER BY id DESC LIMIT 1) AS last_qty,
      (SELECT total_cost FROM purchases WHERE ingredient_id = i.id ORDER BY id DESC LIMIT 1) AS last_cost
    FROM recipe_items r JOIN ingredients i ON i.id = r.ingredient_id ORDER BY r.id`)
  return all<Omit<Product, 'items' | 'unit_cost' | 'profit'>>(db,
    `SELECT p.*, ${STOCK} AS stock FROM products p WHERE archived = 0 ORDER BY name`).map((p) => {
    const own = items.filter((i) => i.product_id === p.id)
    const recipeCost = own.reduce((sum, i) => {
      // Omborda qolmagan bo'lsa, oxirgi xarid narxi olinadi
      const price = i.stock_qty > 0 ? i.stock_value / i.stock_qty : i.last_qty ? i.last_cost! / i.last_qty : 0
      return sum + price * i.qty
    }, 0)
    const unit_cost = Math.round((recipeCost / p.recipe_yield) * (p.sale_type === 'vazn' ? 1000 : 1))
    return {
      ...p, unit_cost, profit: p.price - unit_cost,
      items: own.map(({ ingredient_id, qty, name, unit }) => ({ ingredient_id, qty, name, unit }))
    }
  })
}

export function catalog(db: DB): CatalogItem[] {
  return all<CatalogItem>(db, `SELECT p.id, p.name, p.price, p.sale_type, p.prep_type, p.image, ${STOCK} AS stock,
      (SELECT COALESCE(SUM(remaining_qty),0) FROM batches b WHERE b.product_id = p.id AND p.shelf_days > 0
        AND date(b.created_at, '+' || p.shelf_days || ' days') <= ?) AS expired
    FROM products p WHERE archived = 0 ORDER BY name`, today())
}

/** Oshxona: oldindan pishiriladigan mahsulotlar (narxsiz). */
export function kitchenProducts(db: DB): KitchenProduct[] {
  return catalog(db).filter((p) => p.prep_type === 'oldindan')
    .map((p) => ({ id: p.id, name: p.name, sale_type: p.sale_type, stock: p.stock, image: p.image }))
}

export function saveProduct(db: DB, p: ProductInput): void {
  const name = p.name.trim()
  check(name, 'Mahsulot nomini kiriting')
  check(isCount(p.price), 'Sotuv narxini kiriting')
  check(p.sale_type === 'dona' || p.sale_type === 'vazn', "Sotuv turi noto'g'ri")
  check(p.prep_type === 'oldindan' || p.prep_type === 'buyurtmada', "Tayyorlanish turi noto'g'ri")
  check(isCount(p.recipe_yield), 'Retsept chiqimini kiriting')
  const shelf = p.shelf_days ?? 0
  check(isAmount(shelf) && shelf <= 365, "Yaroqlilik muddati noto'g'ri")
  check(!p.image || (/^data:image\/(jpeg|png|webp);base64,/.test(p.image) && p.image.length <= 150_000), "Rasm noto'g'ri yoki juda katta")
  check(p.items.length > 0, "Retseptga kamida bitta xomashyo qo'shing")
  check(p.items.every((i) => isCount(i.qty)), "Retseptdagi miqdorlar noldan katta bo'lsin")
  check(new Set(p.items.map((i) => i.ingredient_id)).size === p.items.length, 'Retseptda xomashyo takrorlangan')
  tx(db, () => {
    check(!listProducts(db).some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase()), 'Bunday mahsulot bor')
    let id = p.id
    if (id) {
      const old = get<{ sale_type: string; prep_type: string; stock: number }>(db,
        `SELECT sale_type, prep_type, ${STOCK} AS stock FROM products p WHERE id = ?`, id)
      check(old, 'Mahsulot topilmadi')
      check(old.stock === 0 || (old.sale_type === p.sale_type && old.prep_type === p.prep_type),
        "Tayyor qoldig'i bor mahsulotning turini o'zgartirib bo'lmaydi")
      run(db, 'UPDATE products SET name=?, price=?, sale_type=?, prep_type=?, recipe_yield=? WHERE id=?',
        name, p.price, p.sale_type, p.prep_type, p.recipe_yield, id)
      run(db, 'DELETE FROM recipe_items WHERE product_id = ?', id)
    } else {
      id = run(db, 'INSERT INTO products (name, price, sale_type, prep_type, recipe_yield) VALUES (?,?,?,?,?)',
        name, p.price, p.sale_type, p.prep_type, p.recipe_yield)
    }
    run(db, 'UPDATE products SET shelf_days = ?, image = ? WHERE id = ?', shelf, p.image || null, id)
    for (const i of p.items) run(db, 'INSERT INTO recipe_items (product_id, ingredient_id, qty) VALUES (?,?,?)', id, i.ingredient_id, i.qty)
  })
}

export function archiveProduct(db: DB, id: number): void {
  const row = get<{ stock: number }>(db, `SELECT ${STOCK} AS stock FROM products p WHERE id = ?`, id)
  check(row && row.stock === 0, "Tayyor qoldig'i bor mahsulotni o'chirib bo'lmaydi")
  check(!get(db, `SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE oi.product_id = ? AND o.status IN ('yangi','tayyorlanmoqda','tayyor')`, id), 'Bu mahsulot ochiq zakazda bor')
  run(db, 'UPDATE products SET archived = 1 WHERE id = ?', id)
}

/** qty mahsulot (dona yoki g) uchun kerakli xomashyo. */
export function recipeNeeds(db: DB, productId: number, qty: number, needs = new Map<number, number>()): Map<number, number> {
  const p = get<{ recipe_yield: number }>(db, 'SELECT recipe_yield FROM products WHERE id = ?', productId)
  check(p, 'Mahsulot topilmadi')
  for (const i of all<{ ingredient_id: number; qty: number }>(db, 'SELECT ingredient_id, qty FROM recipe_items WHERE product_id = ?', productId)) {
    const need = Math.max(1, Math.round((i.qty * qty) / p.recipe_yield))
    needs.set(i.ingredient_id, (needs.get(i.ingredient_id) ?? 0) + need)
  }
  return needs
}

export function bake(db: DB, productId: number, qty: number, userId: number): void {
  check(isCount(qty), "Miqdor noldan katta bo'lsin")
  tx(db, () => {
    const p = get<{ prep_type: string; archived: number }>(db, 'SELECT prep_type, archived FROM products WHERE id = ?', productId)
    check(p && !p.archived, 'Mahsulot topilmadi')
    check(p.prep_type === 'oldindan', 'Bu mahsulot buyurtma paytida tayyorlanadi')
    const needs = recipeNeeds(db, productId, qty)
    const missing = shortages(db, needs)
    check(missing.length === 0, `Xomashyo yetarli emas:\n${missing.join('\n')}`)
    const id = run(db, `INSERT INTO batches (product_id, qty, remaining_qty, total_cost, remaining_cost, user_id, created_at)
      VALUES (?,?,?,0,0,?,?)`, productId, qty, qty, userId, now())
    let cost = 0
    for (const [ing, need] of needs) cost += consume(db, ing, need, 'pishirish', 'batch', id, userId)
    run(db, 'UPDATE batches SET total_cost = ?, remaining_cost = ? WHERE id = ?', cost, cost, id)
  })
}

export function cancelBatch(db: DB, id: number, userId: number): void {
  tx(db, () => {
    const b = get<{ qty: number; remaining_qty: number; cancelled_at: string | null }>(db, 'SELECT * FROM batches WHERE id = ?', id)
    check(b && !b.cancelled_at, 'Pishirish topilmadi')
    check(b.remaining_qty === b.qty, "Bu partiyadan sotilgan yoki hisobdan chiqarilgan, bekor qilib bo'lmaydi")
    restore(db, 'batch', id, userId)
    run(db, 'UPDATE batches SET cancelled_at = ?, remaining_qty = 0, remaining_cost = 0 WHERE id = ?', now(), id)
  })
}

export function listBatches(db: DB): Batch[] {
  return all<Batch>(db, `SELECT b.*, p.name AS product_name, p.sale_type, u.full_name AS user_name,
      CASE WHEN p.shelf_days > 0 THEN date(b.created_at, '+' || p.shelf_days || ' days') END AS expires FROM batches b
    JOIN products p ON p.id = b.product_id LEFT JOIN users u ON u.id = b.user_id ORDER BY b.id DESC LIMIT 300`)
}

/** Eng eski partiyadan boshlab tayyor mahsulotni ayiradi. */
export function takeFromBatches(db: DB, productId: number, qty: number): { batchId: number; qty: number; cost: number }[] {
  const taken: { batchId: number; qty: number; cost: number }[] = []
  let left = qty
  for (const b of all<{ id: number; remaining_qty: number; remaining_cost: number }>(db,
    'SELECT id, remaining_qty, remaining_cost FROM batches WHERE product_id = ? AND remaining_qty > 0 ORDER BY id', productId)) {
    if (left === 0) break
    const n = Math.min(left, b.remaining_qty)
    const cost = n === b.remaining_qty ? b.remaining_cost : Math.round((b.remaining_cost * n) / b.remaining_qty)
    run(db, 'UPDATE batches SET remaining_qty = remaining_qty - ?, remaining_cost = remaining_cost - ? WHERE id = ?', n, cost, b.id)
    taken.push({ batchId: b.id, qty: n, cost })
    left -= n
  }
  check(left === 0, "Tayyor mahsulot qoldig'i yetarli emas")
  return taken
}
