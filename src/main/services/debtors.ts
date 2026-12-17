import { all, check, get, isCount, now, readAt, run, tx, type DB } from '../db'
import { debtPayments, listDebts } from './debts'
import { consume, move } from './stock'
import { baseOf, factor, fmtQty, toBase, type BaseUnit } from '../../shared/units'
import type { Debtor, DebtorDetail, DebtorInput, DebtorItem, DebtorOp, DebtorOpInput, PayMethod } from '../../shared/types'

const digits = (phone: string) => phone.replace(/\D/g, '').slice(-9)

/** Kassadan nasiyaga yozilgan yoki eski qarzlar telefon raqami bo'yicha qarzdor kartochkasiga bog'lanadi. */
function sync(db: DB): void {
  const loose = all<{ id: number; first_name: string; last_name: string; phone: string; created_at: string }>(db,
    "SELECT id, first_name, last_name, phone, created_at FROM debts WHERE debtor_id IS NULL AND status != 'bekor' ORDER BY id")
  if (!loose.length) return
  tx(db, () => {
    for (const d of loose) {
      const same = all<{ id: number; phone: string }>(db, 'SELECT id, phone FROM debtors WHERE archived = 0')
        .find((p) => digits(p.phone) === digits(d.phone))
      const id = same?.id ?? run(db, 'INSERT INTO debtors (first_name, last_name, phone, created_at) VALUES (?,?,?,?)',
        d.first_name, d.last_name, d.phone, d.created_at)
      run(db, 'UPDATE debts SET debtor_id = ? WHERE id = ?', id, d.id)
    }
  })
}

export function listDebtors(db: DB): Debtor[] {
  sync(db)
  const total = (kind: string) => `COALESCE((SELECT SUM(amount) FROM debtor_ops WHERE debtor_id = p.id AND cancelled_at IS NULL AND kind = '${kind}'),0)`
  const sales = new Map<number, number>()
  const links = new Map(all<{ id: number; debtor_id: number }>(db, 'SELECT id, debtor_id FROM debts WHERE debtor_id IS NOT NULL')
    .map((r) => [r.id, r.debtor_id]))
  const history = new Set(all<{ debtor_id: number }>(db, 'SELECT DISTINCT debtor_id FROM debtor_ops WHERE cancelled_at IS NULL').map((r) => r.debtor_id))
  for (const d of listDebts(db)) {
    const id = links.get(d.id)
    if (id && d.status !== 'bekor') history.add(id)
    if (id && d.status === 'ochiq') sales.set(id, (sales.get(id) ?? 0) + d.remaining)
  }
  return all<Omit<Debtor, 'they_owe' | 'we_owe' | 'sales_debt' | 'settled'>>(db, `
    SELECT p.id, p.first_name, p.last_name, p.phone, p.address, p.note,
      ${total('berdik')} - ${total('tolov_kirim')} AS goods_given, ${total('oldik')} - ${total('tolov_chiqim')} AS goods_taken
    FROM debtors p WHERE p.archived = 0 ORDER BY p.first_name, p.last_name`).map((p) => {
    const sales_debt = sales.get(p.id) ?? 0
    const they_owe = p.goods_given + sales_debt
    return { ...p, sales_debt, they_owe, we_owe: p.goods_taken, settled: history.has(p.id) && !they_owe && !p.goods_taken }
  })
}

const find = (db: DB, id: number): Debtor => {
  const p = listDebtors(db).find((x) => x.id === id)
  check(p, 'Qarzdor topilmadi')
  return p
}

export function saveDebtor(db: DB, d: DebtorInput): number {
  const first = d.first_name?.trim()
  const phone = d.phone?.trim() ?? ''
  check(first, 'Ismni kiriting')
  check(phone.replace(/\D/g, '').length >= 9, 'Telefon raqamini kiriting')
  check(!listDebtors(db).some((p) => p.id !== d.id && digits(p.phone) === digits(phone)), 'Bu telefon raqami bilan qarzdor bor')
  const values = [first, d.last_name?.trim() ?? '', phone, d.address?.trim() ?? '', d.note?.trim() ?? '']
  if (!d.id) {
    return run(db, 'INSERT INTO debtors (first_name, last_name, phone, address, note, created_at) VALUES (?,?,?,?,?,?)', ...values, now())
  }
  find(db, d.id)
  tx(db, () => {
    run(db, 'UPDATE debtors SET first_name = ?, last_name = ?, phone = ?, address = ?, note = ? WHERE id = ?', ...values, d.id!)
    // Qarzdorlik ro'yxatida ham to'g'rilangan ma'lumot ko'rinsin
    run(db, 'UPDATE debts SET first_name = ?, last_name = ?, phone = ? WHERE debtor_id = ?', values[0], values[1], phone, d.id!)
  })
  return d.id
}

export function archiveDebtor(db: DB, id: number): void {
  const p = find(db, id)
  check(p.they_owe === 0 && p.we_owe === 0, "Hisob-kitobi yopilmagan qarzdorni o'chirib bo'lmaydi")
  run(db, 'UPDATE debtors SET archived = 1 WHERE id = ?', id)
}

interface Op {
  id: number; debtor_id: number; kind: DebtorOp['kind']; amount: number; method: string; note: string
  created_at: string; cancelled_at: string | null
}

const findOp = (db: DB, id: number): Op => {
  const op = get<Op>(db, 'SELECT * FROM debtor_ops WHERE id = ?', id)
  check(op && !op.cancelled_at, 'Yozuv topilmadi yoki allaqachon bekor qilingan')
  return op
}

/** Mahsulotlarni ombordan chiqaradi ('berdik') yoki omborga kiritadi ('oldik'). Jami summani qaytaradi. */
function applyItems(db: DB, opId: number, kind: 'berdik' | 'oldik', d: DebtorOpInput, userId: number): number {
  check(d.items?.length, 'Kamida bitta mahsulot kiriting')
  let sum = 0
  for (const line of d.items) {
    const name = line.name?.trim()
    check(name, 'Mahsulotni tanlang')
    const unit = baseOf(line.unit)
    const qty = toBase(line.qty, line.unit)
    check(isCount(qty), "Miqdor noldan katta bo'lsin")
    check(isCount(line.price), `${name}: narxini kiriting`)
    const total = Math.round((line.price * qty) / factor(line.unit))
    let ing = get<{ id: number; unit: BaseUnit; qty: number }>(db,
      'SELECT id, unit, qty FROM ingredients WHERE lower(name) = lower(?) AND archived = 0', name)
    check(!ing || ing.unit === unit, `"${name}" omborda boshqa o'lchovda yuritiladi`)
    let cost = total
    if (kind === 'berdik') {
      check(ing && ing.qty >= qty, `${name}: omborda yetarli emas${ing ? ` (bor ${fmtQty(ing.qty, ing.unit)})` : ''}`)
      cost = consume(db, ing.id, qty, 'qarzga berildi', 'debtor_op', opId, userId)
    } else {
      if (!ing) ing = { id: run(db, 'INSERT INTO ingredients (name, unit, created_at) VALUES (?,?,?)', name, unit, now()), unit, qty: 0 }
      run(db, 'UPDATE ingredients SET qty = qty + ?, stock_value = stock_value + ? WHERE id = ?', qty, total, ing.id)
      move(db, ing.id, qty, total, 'qarzga olindi', 'debtor_op', opId, userId)
    }
    run(db, 'INSERT INTO debtor_items (op_id, ingredient_id, qty, unit, price, total, cost) VALUES (?,?,?,?,?,?,?)',
      opId, ing.id, qty, line.unit, line.price, total, cost)
    sum += total
  }
  return sum
}

/** Yozuvning ombordagi ta'sirini qaytaradi (tahrirlash va bekor qilish uchun). */
function revertItems(db: DB, op: Op, userId: number): void {
  for (const r of all<{ ingredient_id: number; qty: number; cost: number }>(db, 'SELECT ingredient_id, qty, cost FROM debtor_items WHERE op_id = ?', op.id)) {
    const i = get<{ name: string; qty: number; stock_value: number; unit: BaseUnit }>(db, 'SELECT * FROM ingredients WHERE id = ?', r.ingredient_id)!
    if (op.kind === 'berdik') {
      run(db, 'UPDATE ingredients SET qty = qty + ?, stock_value = stock_value + ?, archived = 0 WHERE id = ?', r.qty, r.cost, r.ingredient_id)
      move(db, r.ingredient_id, r.qty, r.cost, 'bekor', 'debtor_op', op.id, userId)
    } else {
      check(i.qty >= r.qty, `${i.name}: olingan mahsulotning bir qismi ishlatilgan (omborda ${fmtQty(i.qty, i.unit)})`)
      const value = i.qty === r.qty ? i.stock_value : Math.min(i.stock_value, r.cost)
      run(db, 'UPDATE ingredients SET qty = qty - ?, stock_value = stock_value - ? WHERE id = ?', r.qty, value, r.ingredient_id)
      move(db, r.ingredient_id, -r.qty, -value, 'bekor', 'debtor_op', op.id, userId)
    }
  }
}

const balance = (db: DB, id: number, kind: 'berdik' | 'oldik') => {
  const p = find(db, id)
  return kind === 'berdik' ? p.goods_given : p.goods_taken
}

export function addOp(db: DB, d: DebtorOpInput, userId: number): void {
  check(d.kind === 'berdik' || d.kind === 'oldik', "Yo'nalishni tanlang")
  tx(db, () => {
    find(db, d.debtor_id)
    const id = run(db, "INSERT INTO debtor_ops (debtor_id, kind, amount, method, note, user_id, created_at) VALUES (?,?,0,'',?,?,?)",
      d.debtor_id, d.kind, d.note?.trim() ?? '', userId, readAt(d.at))
    run(db, 'UPDATE debtor_ops SET amount = ? WHERE id = ?', applyItems(db, id, d.kind, d, userId), id)
  })
}

/** Xato yozilgan mahsulot qarzini tuzatadi: ombor va qarz summasi qayta hisoblanadi. */
export function updateOp(db: DB, id: number, d: DebtorOpInput, userId: number): void {
  tx(db, () => {
    const op = findOp(db, id)
    check(op.kind === 'berdik' || op.kind === 'oldik', "To'lov tahrirlanmaydi: bekor qilib, qaytadan kiriting")
    revertItems(db, op, userId)
    run(db, 'DELETE FROM debtor_items WHERE op_id = ?', id)
    const sum = applyItems(db, id, op.kind, d, userId)
    const at = d.at && d.at.replace('T', ' ').slice(0, 16) !== op.created_at.slice(0, 16) ? readAt(d.at) : op.created_at
    run(db, 'UPDATE debtor_ops SET amount = ?, note = ?, created_at = ? WHERE id = ?', sum, d.note?.trim() ?? '', at, id)
    check(balance(db, op.debtor_id, op.kind) >= 0, "Bu qarzga to'lov qilingan: summa to'langanidan kam bo'lmasin")
  })
}

/** To'lov yozuvini qo'shadi va raqamini qaytaradi. Kassa yozuvi chaqiruvchida. */
export function addPaymentOp(db: DB, debtorId: number, direction: 'kirim' | 'chiqim', amount: number, method: PayMethod, at: string, userId: number): number {
  check(isCount(amount), 'Summani kiriting')
  check(method === 'naqd' || method === 'karta', "To'lov turini tanlang")
  const p = find(db, debtorId)
  check(amount <= (direction === 'kirim' ? p.goods_given : p.goods_taken), "Summa qolgan qarzdan katta")
  return run(db, 'INSERT INTO debtor_ops (debtor_id, kind, amount, method, note, user_id, created_at) VALUES (?,?,?,?,\'\',?,?)',
    debtorId, direction === 'kirim' ? 'tolov_kirim' : 'tolov_chiqim', amount, method, userId, at)
}

const cash = (db: DB, direction: 'kirim' | 'chiqim', amount: number, method: string, source: string, note: string) =>
  run(db, 'INSERT INTO cash_entries (direction, amount, method, source, note, created_at) VALUES (?,?,?,?,?,?)',
    direction, amount, method, source, note, now())

export function pay(db: DB, debtorId: number, direction: 'kirim' | 'chiqim', amount: number, method: PayMethod, userId: number): void {
  check(direction === 'kirim' || direction === 'chiqim', "Yo'nalishni tanlang")
  tx(db, () => {
    addPaymentOp(db, debtorId, direction, amount, method, now(), userId)
    const p = find(db, debtorId)
    cash(db, direction, amount, method, 'qarz', `${p.first_name} ${p.last_name}`.trim())
  })
}

export function cancelOp(db: DB, id: number, userId: number): void {
  tx(db, () => {
    const op = findOp(db, id)
    if (op.kind === 'berdik' || op.kind === 'oldik') {
      revertItems(db, op, userId)
      run(db, 'UPDATE debtor_ops SET cancelled_at = ? WHERE id = ?', now(), id)
      check(balance(db, op.debtor_id, op.kind) >= 0, "Bu qarzga to'lov qilingan. Avval to'lovni bekor qiling")
    } else {
      check(!get(db, "SELECT 1 FROM cash_entries WHERE source = 'qolda' AND cancelled_at IS NULL AND ref = 'person' AND payment_id = ?", id),
        "Bu to'lov Kirim-chiqim bo'limida kiritilgan, o'sha yerdan bekor qiling")
      run(db, 'UPDATE debtor_ops SET cancelled_at = ? WHERE id = ?', now(), id)
      const p = find(db, op.debtor_id)
      cash(db, op.kind === 'tolov_kirim' ? 'chiqim' : 'kirim', op.amount, op.method, 'qaytarish', `To'lov bekor qilindi: ${p.first_name} ${p.last_name}`.trim())
    }
  })
}

export function detail(db: DB, id: number): DebtorDetail {
  find(db, id)
  const ops = all<Omit<DebtorOp, 'items'>>(db, `SELECT o.id, o.kind, o.amount, o.method, o.note, o.created_at, o.cancelled_at, u.full_name AS user_name
    FROM debtor_ops o LEFT JOIN users u ON u.id = o.user_id WHERE o.debtor_id = ? ORDER BY o.created_at DESC, o.id DESC`, id)
  const items = all<DebtorItem & { op_id: number }>(db, `SELECT t.op_id, i.name, i.unit AS base, t.qty, t.unit, t.price, t.total
    FROM debtor_items t JOIN ingredients i ON i.id = t.ingredient_id JOIN debtor_ops o ON o.id = t.op_id WHERE o.debtor_id = ? ORDER BY t.id`, id)
  const mine = new Set(all<{ id: number }>(db, 'SELECT id FROM debts WHERE debtor_id = ?', id).map((r) => r.id))
  return {
    ops: ops.map((o) => ({ ...o, items: items.filter((t) => t.op_id === o.id) })),
    debts: listDebts(db).filter((d) => mine.has(d.id)).map((d) => ({ ...d, payments: debtPayments(db, d.id) }))
  }
}
