// Smena: kassadagi naqd pul va xodim savdosi dastur hisobidan olinadi.
import { all, check, get, isAmount, now, run, today, tx, type DB } from '../db'
import type { Shift } from '../../shared/types'

interface Row extends Shift { first_entry: number; last_entry: number | null }

const SOLD = `FROM sales x WHERE x.user_id = s.user_id AND x.cancelled_at IS NULL
  AND x.created_at BETWEEN s.opened_at AND COALESCE(s.closed_at, '9999')`

/** Smena savdosi yig'indisi; aralash to'lov bazada 'naqd' + card_amount. */
const sum = (value: string) => `(SELECT COALESCE(SUM(${value}),0) ${SOLD})`

const SHIFT = `SELECT s.*, u.full_name AS user_name, c.full_name AS closed_by_name,
    (SELECT COUNT(*) ${SOLD}) AS sales, ${sum('total')} AS revenue,
    ${sum("CASE x.payment WHEN 'naqd' THEN total - card_amount ELSE 0 END")} AS cash,
    ${sum("CASE x.payment WHEN 'karta' THEN total WHEN 'naqd' THEN card_amount ELSE 0 END")} AS card,
    ${sum("CASE x.payment WHEN 'nasiya' THEN total ELSE 0 END")} AS credit FROM shifts s
  LEFT JOIN users u ON u.id = s.user_id LEFT JOIN users c ON c.id = s.closed_by`

/** Smena davomidagi naqd harakat, manbalar bo'yicha. */
function moves(db: DB, s: Row): { source: string; amount: number }[] {
  return all(db, `SELECT source, SUM(CASE direction WHEN 'kirim' THEN amount ELSE -amount END) AS amount
    FROM cash_entries WHERE method = 'naqd' AND id > ? AND id <= ? GROUP BY source`,
    s.first_entry, s.last_entry ?? Number.MAX_SAFE_INTEGER)
}

const expectedOf = (db: DB, s: Row) => s.opening_cash + moves(db, s).reduce((sum, m) => sum + m.amount, 0)

function present(db: DB, s: Row, admin: boolean): Shift {
  const { first_entry: _, last_entry: __, ...shift } = s
  if (admin) return { ...shift, expected: s.closed_at ? s.expected : expectedOf(db, s), moves: moves(db, s) }
  // Xodim pulni "ko'r-ko'rona" sanaydi: kutilgan summa yopilgandan keyin ko'rinadi
  return { ...shift, expected: s.closed_at ? s.expected : null }
}

const openRow = (db: DB) => get<Row>(db, `${SHIFT} WHERE s.closed_at IS NULL`)

export function currentShift(db: DB, admin: boolean): Shift | null {
  const s = openRow(db)
  return s ? present(db, s, admin) : null
}

function insert(db: DB, cash: number, userId: number): void {
  run(db, `INSERT INTO shifts (user_id, opened_at, opening_cash, first_entry)
    VALUES (?,?,?,(SELECT COALESCE(MAX(id),0) FROM cash_entries))`, userId, now(), cash)
}

/** counted: null bo'lsa, pul sanalmagan (kamomad hisoblanmaydi). */
function finish(db: DB, s: Row, counted: number | null, note: string, userId: number): void {
  run(db, `UPDATE shifts SET closed_at = ?, closed_by = ?, counted = ?, expected = ?, note = ?,
    last_entry = (SELECT COALESCE(MAX(id),0) FROM cash_entries) WHERE id = ?`,
    now(), userId, counted, expectedOf(db, s), note.trim(), s.id)
}

/** Xodim PIN bilan kirganda smena o'zi ochiladi; boshqa xodim yoki kechagi smena avval yopiladi. */
export function ensureShift(db: DB, userId: number): void {
  tx(db, () => {
    const open = openRow(db)
    if (open && open.user_id === userId && open.opened_at.slice(0, 10) === today()) return
    if (open) finish(db, open, null, 'Avtomatik yopildi', userId)
    // Kassada qolgan pul keyingi smenaga o'tadi
    const last = get<{ counted: number | null; expected: number }>(db,
      'SELECT counted, expected FROM shifts WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 1')
    insert(db, Math.max(0, last?.counted ?? last?.expected ?? 0), userId)
  })
}

export function closeShift(db: DB, counted: number | null, note: string, userId: number, admin: boolean): Shift {
  check(counted === null || isAmount(counted), 'Sanalgan pulni kiriting')
  return tx(db, () => {
    const s = openRow(db)
    check(s, "Ochiq smena yo'q")
    check(admin || s.user_id === userId, `Smenani ${s.user_name} yoki Admin yopadi`)
    finish(db, s, counted, note, userId)
    return present(db, get<Row>(db, `${SHIFT} WHERE s.id = ?`, s.id)!, admin)
  })
}

export function listShifts(db: DB): Shift[] {
  return all<Row>(db, `${SHIFT} ORDER BY s.id DESC LIMIT 200`).map((s) => present(db, s, true))
}
