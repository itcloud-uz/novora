import { all, check, get, isCount, isDate, now, readAt, run, tx, type DB } from '../db'
import { listDebts } from './debts'
import { addPaymentOp, listDebtors } from './debtors'
import type {
  CashChange, CashEntry, CashInput, MoneySummary, Loan, LoanInput, LoanPayment, PayMethod, Supplier, SupplierHistory, SupplierInput, SupplierPayment, SupplierPurchase
} from '../../shared/types'

const checkMethod = (method: string) => check(method === 'naqd' || method === 'karta', "To'lov turini tanlang")

/** Kassa pul harakati. */
function cash(db: DB, direction: 'kirim' | 'chiqim', amount: number, method: PayMethod, source: string, note: string): void {
  run(db, 'INSERT INTO cash_entries (direction, amount, method, source, note, created_at) VALUES (?,?,?,?,?,?)',
    direction, amount, method, source, note, now())
}

// ---------- Umumiy holat ----------

export function summary(db: DB): MoneySummary {
  const balanceOf = (method: PayMethod) => get<{ v: number }>(db,
    "SELECT COALESCE(SUM(CASE direction WHEN 'kirim' THEN amount ELSE -amount END),0) AS v FROM cash_entries WHERE method = ?", method)!.v
  const sum = (values: number[]) => values.reduce((a, v) => a + v, 0)
  const suppliers = listSuppliers(db)
  const loans = listLoans(db)
  const loanSum = (direction: 'berdik' | 'oldik') => sum(loans.filter((l) => l.direction === direction).map((l) => l.remaining))
  const cashNow = balanceOf('naqd')
  const card = balanceOf('karta')
  const supplierDebt = sum(suppliers.map((s) => s.debt))
  const loansTaken = loanSum('oldik')
  const loansGiven = loanSum('berdik')
  const customerDebt = sum(listDebts(db).filter((d) => d.status === 'ochiq').map((d) => d.remaining))
  const debtors = listDebtors(db)
  const goodsGiven = sum(debtors.map((d) => d.goods_given))
  const goodsTaken = sum(debtors.map((d) => d.goods_taken))
  const balance = cashNow + card + customerDebt + loansGiven + goodsGiven - supplierDebt - loansTaken - goodsTaken
  return { cash: cashNow, card, balance, supplierDebt, loansTaken, customerDebt, loansGiven, goodsGiven, goodsTaken, suppliers }
}

// ---------- Qo'lda kirim va chiqim ----------

const CATEGORIES = {
  kirim: ['qarzdor', 'taminotchi', 'boshlangich', 'boshqa'], chiqim: ['qarzdor', 'taminotchi', 'ijara', 'kommunal', 'oylik', 'boshqa']
}

/** Kiritilgan ma'lumotni tekshirib, bazaga yoziladigan qiymatlarni qaytaradi. */
function readCash(db: DB, c: CashInput) {
  check(c.direction === 'kirim' || c.direction === 'chiqim', "Tur noto'g'ri")
  check(isCount(c.amount), 'Summani kiriting')
  checkMethod(c.method)
  const category = c.category ?? 'boshqa'
  check(CATEGORIES[c.direction].includes(category), 'Turini tanlang')
  const supplier = category === 'taminotchi' ? c.supplier_id : null
  check(category !== 'taminotchi' || (supplier && get(db, 'SELECT 1 FROM suppliers WHERE id = ?', supplier)), "Ta'minotchini tanlang")
  const note = c.note?.trim() ?? ''
  check(category !== 'boshqa' || note, 'Izoh yozing: pul nima uchun')
  return { category, supplier: supplier ?? null, note, at: readAt(c.at) }
}

const CATEGORY_NAME: Record<string, string> = {
  qarzdor: 'Qarzdorlar', boshlangich: "Boshlang'ich pul", taminotchi: "Ta'minotchi", ijara: 'Ijara', kommunal: 'Kommunal', oylik: 'Oylik', boshqa: 'Boshqa'
}

/** Tarixda ko'rsatiladigan bir qatorli ko'rinish. */
function describe(db: DB, id: number): string {
  const e = get<CashEntry>(db, 'SELECT *, (SELECT name FROM suppliers WHERE id = cash_entries.supplier_id) AS supplier_name FROM cash_entries WHERE id = ?', id)!
  return [e.direction === 'kirim' ? 'Kirim' : 'Chiqim', CATEGORY_NAME[e.category] ?? 'Boshqa', e.supplier_name || e.party,
    `${String(e.amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`, e.method === 'karta' ? 'Bank kartasi' : 'Naqd pul',
    e.created_at.slice(0, 16), e.note].filter(Boolean).join(' · ')
}

const log = (db: DB, id: number, action: string, before: string, after: string, userId: number) =>
  run(db, 'INSERT INTO cash_log (entry_id, action, before, after, user_id, created_at) VALUES (?,?,?,?,?,?)',
    id, action, before, after, userId, now())

interface Link { ref: CashEntry['ref']; refId: number | null; paymentId: number | null; saleId: number | null; party: string }
const NO_LINK: Link = { ref: '', refId: null, paymentId: null, saleId: null, party: '' }

/** «Qarzdorlar» turidagi yozuvni qarz hisobiga qo'llaydi. */
function applyDebtor(db: DB, c: CashInput, direction: 'kirim' | 'chiqim', at: string, userId: number): Link {
  const [kind, raw] = (c.debtor ?? '').split(':')
  const id = Number(raw)
  if (kind === 'new') {
    const name = c.debtor_name?.trim()
    check(name, 'Ismni kiriting')
    const loanId = run(db, `INSERT INTO loans (direction, name, phone, amount, method, note, due_date, user_id, created_at)
      VALUES (?,?,'',?,?,?,'',?,?)`, direction === 'kirim' ? 'oldik' : 'berdik', name, c.amount, c.method, c.note?.trim() ?? '', userId, at)
    return { ref: 'newloan', refId: loanId, paymentId: null, saleId: null, party: name }
  }
  if (kind === 'debt') {
    check(direction === 'kirim', 'Mijoz qarzi faqat kirim bo\'ladi')
    const d = listDebts(db).find((x) => x.id === id)
    check(d && d.status === 'ochiq', 'Ochiq qarz topilmadi')
    check(c.amount <= d.remaining, "Summa qolgan qarzdan katta")
    const paymentId = run(db, 'INSERT INTO debt_payments (debt_id, amount, method, user_id, created_at) VALUES (?,?,?,?,?)',
      id, c.amount, c.method, userId, at)
    if (c.amount === d.remaining) run(db, "UPDATE debts SET status = 'yopilgan' WHERE id = ?", id)
    return { ref: 'debt', refId: id, paymentId, saleId: d.sale_id, party: `${d.first_name} ${d.last_name}`.trim() }
  }
  if (kind === 'person') {
    const paymentId = addPaymentOp(db, id, direction, c.amount, c.method, at, userId)
    const p = listDebtors(db).find((x) => x.id === id)!
    return { ref: 'person', refId: id, paymentId, saleId: null, party: `${p.first_name} ${p.last_name}`.trim() }
  }
  check(kind === 'loan', 'Qarzdorni tanlang')
  const l = findLoan(db, id)
  check(l.direction === (direction === 'kirim' ? 'berdik' : 'oldik'), "Bu qarzga mos kelmaydi")
  check(c.amount <= l.remaining, "Summa qolgan qarzdan katta")
  const paymentId = run(db, 'INSERT INTO loan_payments (loan_id, amount, method, user_id, created_at) VALUES (?,?,?,?,?)',
    id, c.amount, c.method, userId, at)
  return { ref: 'loan', refId: id, paymentId, saleId: null, party: l.name }
}

/** Yozuv tahrirlanganda yoki bekor qilinganda qarz hisobidagi ta'siri qaytariladi. */
function undoDebtor(db: DB, e: CashEntry & { payment_id: number | null }): void {
  if (e.ref === 'debt') {
    const d = listDebts(db).find((x) => x.id === e.ref_id)
    check(d, "Bu qarzning cheki bekor qilingan, yozuvni o'zgartirib bo'lmaydi")
    run(db, 'DELETE FROM debt_payments WHERE id = ?', e.payment_id)
    run(db, "UPDATE debts SET status = 'ochiq' WHERE id = ?", e.ref_id)
  } else if (e.ref === 'person') {
    run(db, 'UPDATE debtor_ops SET cancelled_at = ? WHERE id = ?', now(), e.payment_id)
  } else if (e.ref === 'loan') {
    run(db, 'DELETE FROM loan_payments WHERE id = ?', e.payment_id)
  } else if (e.ref === 'newloan') {
    check(findLoan(db, e.ref_id!).paid === 0, "Bu qarzga to'lov qilingan. Avval to'lovlarni bekor qiling")
    run(db, 'UPDATE loans SET cancelled_at = ? WHERE id = ?', now(), e.ref_id)
  }
}

const setLink = (db: DB, id: number, k: Link) =>
  run(db, 'UPDATE cash_entries SET ref = ?, ref_id = ?, payment_id = ?, sale_id = ?, party = ? WHERE id = ?',
    k.ref, k.refId, k.paymentId, k.saleId, k.party, id)

/** Qarz shu bo'limdan ochilgan yoki to'langan bo'lsa, u yerdan o'chirilmaydi: pul ikki marta qaytib ketadi. */
const linked = (db: DB, ref: string, column: 'ref_id' | 'payment_id', id: number) =>
  get(db, `SELECT 1 FROM cash_entries WHERE source = 'qolda' AND cancelled_at IS NULL AND ref = ? AND ${column} = ?`, ref, id)

export function addCash(db: DB, c: CashInput, userId: number): void {
  tx(db, () => {
    const v = readCash(db, c)
    const id = run(db, `INSERT INTO cash_entries (direction, amount, method, source, note, created_at, category, supplier_id)
      VALUES (?,?,?,'qolda',?,?,?,?)`, c.direction, c.amount, c.method, v.note, v.at, v.category, v.supplier)
    if (v.category === 'qarzdor') setLink(db, id, applyDebtor(db, c, c.direction, v.at, userId))
    log(db, id, 'qoshildi', '', describe(db, id), userId)
  })
}

export function cashHistory(db: DB, id: number): CashChange[] {
  return all<CashChange>(db, `SELECT l.id, l.action, l.before, l.after, l.created_at, u.full_name AS user_name
    FROM cash_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.entry_id = ? ORDER BY l.id`, id)
}

const manual = (db: DB, id: number) => {
  const e = get<CashEntry & { payment_id: number | null }>(db, 'SELECT * FROM cash_entries WHERE id = ?', id)
  check(e && e.source === 'qolda' && !e.cancelled_at, 'Yozuv topilmadi yoki allaqachon bekor qilingan')
  return e
}

/** Xato yozilgan qo'lda kirim yoki chiqimni tuzatadi. Kirimni chiqimga aylantirib bo'lmaydi. */
export function updateCash(db: DB, id: number, c: CashInput, userId: number): void {
  tx(db, () => {
    const e = manual(db, id)
    const v = readCash(db, { ...c, direction: e.direction })
    // Sana o'zgarmagan bo'lsa, soniyasi ham saqlanadi
    const at = e.created_at.slice(0, 16) === v.at.slice(0, 16) ? e.created_at : v.at
    const before = describe(db, id)
    run(db, 'UPDATE cash_entries SET amount = ?, method = ?, note = ?, created_at = ?, category = ?, supplier_id = ? WHERE id = ?',
      c.amount, c.method, v.note, at, v.category, v.supplier, id)
    undoDebtor(db, e)
    setLink(db, id, v.category === 'qarzdor' ? applyDebtor(db, c, e.direction, at, userId) : NO_LINK)
    const after = describe(db, id)
    if (after !== before) log(db, id, 'tahrirlandi', before, after, userId)
  })
}

/** Faqat qo'lda kiritilgan yozuv bekor qilinadi; qolganlari o'z bo'limidan. */
export function cancelCash(db: DB, id: number, userId: number): void {
  tx(db, () => {
    const e = manual(db, id)
    run(db, 'UPDATE cash_entries SET cancelled_at = ? WHERE id = ?', now(), id)
    log(db, id, 'bekor', describe(db, id), '', userId)
    undoDebtor(db, e)
    // Teskari yozuv asl sanaga qo'yiladi: o'sha davr hisobi nolga tushadi
    // sale_id ko'chiriladi: chek keyin bekor qilinsa, pul ikki marta qaytmaydi
    run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at, sale_id) VALUES (?,?,?,'qaytarish',?,?,(SELECT sale_id FROM cash_entries WHERE id = ?))",
      e.direction === 'kirim' ? 'chiqim' : 'kirim', e.amount, e.method, `Bekor qilindi: ${e.party || e.note || 'qo\'lda yozuv'}`, e.created_at, id)
  })
}

// ---------- Ta'minotchilar ----------

export function listSuppliers(db: DB): Supplier[] {
  const moved = (direction: string) => `COALESCE((SELECT SUM(amount) FROM cash_entries WHERE supplier_id = s.id
    AND source = 'qolda' AND cancelled_at IS NULL AND direction = '${direction}'),0)`
  return all<Omit<Supplier, 'debt' | 'owed'>>(db, `
    SELECT s.id, s.name, s.phone, s.note, s.last_name, s.address, s.products,
      COALESCE((SELECT SUM(total_cost) FROM purchases WHERE supplier_id = s.id AND cancelled_at IS NULL),0) AS bought,
      COALESCE((SELECT SUM(total_cost) FROM purchases WHERE supplier_id = s.id AND cancelled_at IS NULL AND method = 'nasiya'),0) AS credit,
      COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_id = s.id AND cancelled_at IS NULL),0) AS paid,
      (SELECT MAX(created_at) FROM purchases WHERE supplier_id = s.id AND cancelled_at IS NULL) AS last_purchase,
      ${moved('kirim')} AS received, ${moved('chiqim')} AS given
    FROM suppliers s WHERE s.archived = 0 ORDER BY s.name`).map((s) => {
    const debt = s.credit + s.received - s.given - s.paid
    return { ...s, debt, owed: owedGoods(db, s.id, debt) }
  })
}

/** Qarzni tashkil qilayotgan mahsulotlar: eng yangi nasiya kirimlardan qarz summasiga yetguncha. */
function owedGoods(db: DB, supplierId: number, debt: number): SupplierPurchase[] {
  if (debt <= 0) return []
  let left = debt
  return all<SupplierPurchase>(db, `SELECT p.id, p.created_at, i.name, i.unit, p.qty, p.total_cost, p.method
    FROM purchases p JOIN ingredients i ON i.id = p.ingredient_id
    WHERE p.supplier_id = ? AND p.method = 'nasiya' AND p.cancelled_at IS NULL ORDER BY p.id DESC`, supplierId)
    .filter((p) => {
      const needed = left > 0
      left -= p.total_cost
      return needed
    })
}

const findSupplier = (db: DB, id: number): Supplier => {
  const s = listSuppliers(db).find((x) => x.id === id)
  check(s, "Ta'minotchi topilmadi")
  return s
}

export function saveSupplier(db: DB, s: SupplierInput): void {
  const first = s.name?.trim()
  check(first, "Ta'minotchi ismini kiriting")
  const last = s.last_name?.trim() ?? ''
  const name = `${first} ${last}`.trim()
  check(!listSuppliers(db).some((x) => x.id !== s.id && x.name.toLowerCase() === name.toLowerCase()), "Bunday ta'minotchi bor")
  const values = [name, last, s.phone?.trim() ?? '', s.address?.trim() ?? '', s.products?.trim() ?? '', s.note?.trim() ?? '']
  if (s.id) {
    findSupplier(db, s.id)
    run(db, 'UPDATE suppliers SET name = ?, last_name = ?, phone = ?, address = ?, products = ?, note = ? WHERE id = ?', ...values, s.id)
  } else {
    run(db, 'INSERT INTO suppliers (name, last_name, phone, address, products, note, created_at) VALUES (?,?,?,?,?,?,?)', ...values, now())
  }
}

export function archiveSupplier(db: DB, id: number): void {
  check(findSupplier(db, id).debt === 0, "Hisob-kitobi yopilmagan ta'minotchini o'chirib bo'lmaydi")
  run(db, 'UPDATE suppliers SET archived = 1 WHERE id = ?', id)
}

export function paySupplier(db: DB, id: number, amount: number, method: PayMethod, userId: number): void {
  check(isCount(amount), 'Summani kiriting')
  checkMethod(method)
  tx(db, () => {
    const s = findSupplier(db, id)
    check(amount <= s.debt, "To'lov qarzdan katta")
    cash(db, 'chiqim', amount, method, 'taminotchi', s.name)
    run(db, 'INSERT INTO supplier_payments (supplier_id, amount, method, user_id, created_at) VALUES (?,?,?,?,?)',
      id, amount, method, userId, now())
  })
}

export function cancelSupplierPayment(db: DB, id: number): void {
  tx(db, () => {
    const p = get<{ supplier_id: number; amount: number; method: PayMethod; cancelled_at: string | null }>(db,
      'SELECT * FROM supplier_payments WHERE id = ?', id)
    check(p && !p.cancelled_at, "To'lov topilmadi yoki allaqachon bekor qilingan")
    run(db, 'UPDATE supplier_payments SET cancelled_at = ? WHERE id = ?', now(), id)
    const { name } = get<{ name: string }>(db, 'SELECT name FROM suppliers WHERE id = ?', p.supplier_id)!
    cash(db, 'kirim', p.amount, p.method, 'qaytarish', `To'lov bekor qilindi: ${name}`)
  })
}

export function supplierHistory(db: DB, id: number): SupplierHistory {
  findSupplier(db, id)
  return {
    money: all<CashEntry>(db, `SELECT * FROM cash_entries WHERE supplier_id = ? AND source = 'qolda' AND cancelled_at IS NULL
      ORDER BY created_at DESC LIMIT 200`, id),
    purchases: all<SupplierPurchase>(db, `SELECT p.id, p.created_at, i.name, i.unit, p.qty, p.total_cost, p.method
      FROM purchases p JOIN ingredients i ON i.id = p.ingredient_id
      WHERE p.supplier_id = ? AND p.cancelled_at IS NULL ORDER BY p.id DESC LIMIT 200`, id),
    payments: all<SupplierPayment>(db, `SELECT p.id, p.amount, p.method, p.created_at, p.cancelled_at, u.full_name AS user_name
      FROM supplier_payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.supplier_id = ? ORDER BY p.id DESC LIMIT 200`, id)
  }
}

// ---------- Pul qarzi (mahsulotsiz) ----------

export function listLoans(db: DB): Loan[] {
  return all<Omit<Loan, 'remaining'>>(db, `
    SELECT l.*, COALESCE((SELECT SUM(amount) FROM loan_payments WHERE loan_id = l.id AND cancelled_at IS NULL),0) AS paid,
      (SELECT full_name FROM users WHERE id = l.user_id) AS user_name
    FROM loans l WHERE l.cancelled_at IS NULL ORDER BY l.id DESC`).map((l) => ({ ...l, remaining: l.amount - l.paid }))
}

const findLoan = (db: DB, id: number): Loan => {
  const l = listLoans(db).find((x) => x.id === id)
  check(l, 'Qarz topilmadi')
  return l
}

/** berdik: pul kassadan chiqadi. oldik: pul kassaga kiradi. Savdo, foyda va omborga ta'sir qilmaydi. */
export function addLoan(db: DB, l: LoanInput, userId: number): void {
  check(l.direction === 'berdik' || l.direction === 'oldik', "Yo'nalishni tanlang")
  check(l.name?.trim(), 'Ismni kiriting')
  check(isCount(l.amount), 'Qarz summasini kiriting')
  checkMethod(l.method)
  check(!l.due_date || isDate(l.due_date), "Muddat noto'g'ri")
  tx(db, () => {
    run(db, `INSERT INTO loans (direction, name, phone, amount, method, note, due_date, user_id, created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`, l.direction, l.name.trim(), l.phone?.trim() ?? '', l.amount, l.method, l.note?.trim() ?? '',
      l.due_date ?? '', userId, now())
    cash(db, l.direction === 'berdik' ? 'chiqim' : 'kirim', l.amount, l.method, 'pulqarz',
      `${l.direction === 'berdik' ? 'Qarz berildi' : 'Qarz olindi'}: ${l.name.trim()}`)
  })
}

/** Xato yozilgan qarz: to'lovi bo'lmasa bekor qilinadi, pul qaytadi. */
export function cancelLoan(db: DB, id: number): void {
  tx(db, () => {
    const l = findLoan(db, id)
    check(l.paid === 0, "Avval to'lovlarini bekor qiling")
    check(!linked(db, 'newloan', 'ref_id', id), "Bu qarz Kirim-chiqim bo'limida kiritilgan, o'sha yerdan bekor qiling")
    run(db, 'UPDATE loans SET cancelled_at = ? WHERE id = ?', now(), id)
    cash(db, l.direction === 'berdik' ? 'kirim' : 'chiqim', l.amount, l.method, 'qaytarish', `Qarz yozuvi bekor qilindi: ${l.name}`)
  })
}

export function payLoan(db: DB, id: number, amount: number, method: PayMethod, userId: number): void {
  check(isCount(amount), 'Summani kiriting')
  checkMethod(method)
  tx(db, () => {
    const l = findLoan(db, id)
    check(amount <= l.remaining, "To'lov qolgan qarzdan katta")
    run(db, 'INSERT INTO loan_payments (loan_id, amount, method, user_id, created_at) VALUES (?,?,?,?,?)', id, amount, method, userId, now())
    cash(db, l.direction === 'berdik' ? 'kirim' : 'chiqim', amount, method, 'pulqarz',
      `${l.direction === 'berdik' ? 'Qarz qaytdi' : 'Qarz to\'landi'}: ${l.name}`)
  })
}

export function cancelLoanPayment(db: DB, id: number): void {
  tx(db, () => {
    const p = get<{ loan_id: number; amount: number; method: PayMethod; cancelled_at: string | null }>(db,
      'SELECT * FROM loan_payments WHERE id = ?', id)
    check(p && !p.cancelled_at, "To'lov topilmadi yoki allaqachon bekor qilingan")
    check(!linked(db, 'loan', 'payment_id', id), "Bu to'lov Kirim-chiqim bo'limida kiritilgan, o'sha yerdan bekor qiling")
    const l = findLoan(db, p.loan_id)
    run(db, 'UPDATE loan_payments SET cancelled_at = ? WHERE id = ?', now(), id)
    cash(db, l.direction === 'berdik' ? 'chiqim' : 'kirim', p.amount, p.method, 'qaytarish', `To'lov bekor qilindi: ${l.name}`)
  })
}

export function loanPayments(db: DB, id: number): LoanPayment[] {
  return all<LoanPayment>(db, `SELECT p.id, p.amount, p.method, p.created_at, p.cancelled_at, u.full_name AS user_name
    FROM loan_payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.loan_id = ? ORDER BY p.id`, id)
}
