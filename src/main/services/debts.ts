import { all, check, get, isAmount, isCount, isDate, now, run, today, tx, type DB } from '../db'
import { getSettings } from './auth'
import type { Debt, DebtPayment, ManualDebtInput, PayMethod } from '../../shared/types'

export function listDebts(db: DB): Debt[] {
  const t = today()
  const d = new Date()
  d.setDate(d.getDate() + (Number(getSettings(db).reminder_days) || 0))
  const soon = now(d).slice(0, 10)
  return all<Omit<Debt, 'remaining' | 'urgency'>>(db, `
    SELECT d.*, COALESCE((SELECT SUM(amount) FROM debt_payments WHERE debt_id = d.id),0) AS paid,
      COALESCE((SELECT group_concat(name, ', ') FROM sale_items WHERE sale_id = d.sale_id), d.note) AS items,
      (SELECT MAX(created_at) FROM sms_log WHERE debt_id = d.id) AS last_sms,
      (SELECT full_name FROM users WHERE id = d.user_id) AS user_name
    FROM debts d WHERE d.status != 'bekor' ORDER BY d.status, d.due_date`).map((r) => {
    const remaining = r.total - r.advance - r.paid
    const urgency = r.status !== 'ochiq' ? 'ok' : r.due_date < t ? 'overdue' : r.due_date <= soon ? 'soon' : 'ok'
    return { ...r, remaining, urgency }
  })
}

/** Sotuvsiz qarz (masalan, daftardagi eski qarz). Savdo va omborga ta'sir qilmaydi; boshlang'ich to'lov kassaga kiradi. */
export function addDebt(db: DB, d: ManualDebtInput, userId: number): void {
  check(d.first_name?.trim(), 'Ismni kiriting')
  check(d.phone?.replace(/\D/g, '').length >= 9, 'Telefon raqamini kiriting')
  check(isCount(d.amount), 'Qarz summasini kiriting')
  check(isDate(d.due_date), 'Muddatni tanlang')
  const advance = d.advance ?? 0
  const method = advance > 0 ? d.advance_method : ''
  check(isAmount(advance) && advance < d.amount, "Boshlang'ich to'lov qarz summasidan kam bo'lsin")
  check(advance === 0 || method === 'naqd' || method === 'karta', "To'lov turini tanlang")
  tx(db, () => {
    const time = now()
    run(db, `INSERT INTO debts (first_name, last_name, phone, total, advance, advance_method, due_date, status, created_at, note, user_id)
      VALUES (?,?,?,?,?,?,?,'ochiq',?,?,?)`, d.first_name.trim(), d.last_name?.trim() ?? '', d.phone.trim(), d.amount,
      advance, method!, d.due_date, time, d.note?.trim() ?? '', userId)
    if (advance > 0) {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at) VALUES ('kirim',?,?,'avans',?,?)",
        advance, method!, `${d.first_name.trim()} ${d.last_name?.trim() ?? ''}`.trim(), time)
    }
  })
}

/** Xato yozilgan qo'lda qarz. Sotuvdan tug'ilgan qarz chek bekor qilinganda yopiladi. */
export function cancelDebt(db: DB, id: number): void {
  tx(db, () => {
    const d = listDebts(db).find((x) => x.id === id)
    check(d && d.status === 'ochiq' && d.sale_id === null, "Faqat qo'lda kiritilgan ochiq qarz bekor qilinadi")
    check(d.paid === 0, "To'lov qilingan qarzni bekor qilib bo'lmaydi")
    run(db, "UPDATE debts SET status = 'bekor' WHERE id = ?", id)
    // Boshlang'ich to'lov olingan bo'lsa, pul kassadan qaytadi
    const { advance_method } = get<{ advance_method: string }>(db, 'SELECT advance_method FROM debts WHERE id = ?', id)!
    if (d.advance > 0) {
      run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, created_at) VALUES ('chiqim',?,?,'qaytarish',?,?)",
        d.advance, advance_method, 'Qarz yozuvi bekor qilindi', now())
    }
  })
}

export function payDebt(db: DB, id: number, amount: number, method: PayMethod, userId: number): void {
  check(isCount(amount), 'Summani kiriting')
  check(method === 'naqd' || method === 'karta', "To'lov turini tanlang")
  tx(db, () => {
    const d = listDebts(db).find((x) => x.id === id)
    check(d && d.status === 'ochiq', 'Ochiq qarz topilmadi')
    check(amount <= d.remaining, "To'lov qolgan qarzdan katta")
    const time = now()
    run(db, 'INSERT INTO debt_payments (debt_id, amount, method, user_id, created_at) VALUES (?,?,?,?,?)', id, amount, method, userId, time)
    run(db, "INSERT INTO cash_entries (direction, amount, method, source, note, sale_id, created_at) VALUES ('kirim',?,?,'qarz',?,?,?)",
      amount, method, `${d.first_name} ${d.last_name}`, d.sale_id, time)
    if (amount === d.remaining) run(db, "UPDATE debts SET status = 'yopilgan' WHERE id = ?", id)
  })
}

export function debtPayments(db: DB, id: number): DebtPayment[] {
  check(get(db, 'SELECT 1 FROM debts WHERE id = ?', id), 'Qarz topilmadi')
  return all<DebtPayment>(db, `SELECT p.id, p.amount, p.method, p.created_at, u.full_name AS user_name
    FROM debt_payments p LEFT JOIN users u ON u.id = p.user_id WHERE debt_id = ? ORDER BY p.id`, id)
}
