import { all, now, today, type DB } from '../db'
import type { PayrollDay, PayrollRow, PayType } from '../../shared/types'

const seconds = (from: string, to: string) => Math.max(0, (Date.parse(to.replace(' ', 'T')) - Date.parse(from.replace(' ', 'T'))) / 1000)

/**
 * Ish haqi hisoboti: soatbay (Kassaga PIN bilan kirgandan «Ishni tugatish»gacha), foizli (o'z savdosidan) va donabay (sotgan narsalari soniga).
 * Vaznda sotilgan har bir qator 1 dona hisoblanadi.
 * Bugun tugatilmagan ish hozirgi vaqtgacha hisoblanadi; oldingi kundan qolgan ochiq yozuv hisoblanmaydi.
 */
export function payroll(db: DB, from: string, to: string): PayrollRow[] {
  const users = all<{ id: number; full_name: string; active: number; pay_type: PayType; salary: number; hour_rate: number; percent: number; item_rate: number }>(db,
    "SELECT id, full_name, active, pay_type, salary, hour_rate, percent, item_rate FROM users WHERE role = 'cashier' ORDER BY full_name")
  const visits = all<{ user_id: number; came_at: string; left_at: string | null; rate: number }>(db,
    'SELECT user_id, came_at, left_at, rate FROM attendance WHERE substr(came_at,1,10) BETWEEN ? AND ? ORDER BY came_at', from, to)
  const sales = all<{ user_id: number; day: string; total: number; staff_percent: number; staff_item: number; items: number }>(db,
    `SELECT s.user_id, substr(s.created_at,1,10) AS day, s.total, s.staff_percent, s.staff_item,
        (SELECT COALESCE(SUM(CASE WHEN i.sale_type = 'dona' THEN i.qty ELSE 1 END), 0) FROM sale_items i WHERE i.sale_id = s.id) AS items
      FROM sales s WHERE s.cancelled_at IS NULL AND substr(s.created_at,1,10) BETWEEN ? AND ?`, from, to)
  const paid = all<{ employee_id: number; amount: number }>(db,
    `SELECT employee_id, SUM(amount) AS amount FROM expenses
      WHERE employee_id IS NOT NULL AND cancelled_at IS NULL AND expense_date BETWEEN ? AND ? GROUP BY employee_id`, from, to)

  return users.flatMap((u) => {
    const days = new Map<string, PayrollDay & { time: number; bonus: number }>()
    const day = (date: string) => {
      if (!days.has(date)) days.set(date, { date, minutes: 0, visits: [], sales: 0, items: 0, revenue: 0, earned: 0, time: 0, bonus: 0 })
      return days.get(date)!
    }
    for (const v of visits.filter((v) => v.user_id === u.id)) {
      const date = v.came_at.slice(0, 10)
      const running = !v.left_at && date === today()
      // left_at = came_at: xodim «Ishni tugatish»ni bosmagan, keyingi kirishda yozuv nol vaqt bilan yopilgan
      const lost = v.left_at === v.came_at || (!v.left_at && !running)
      const spent = lost ? 0 : seconds(v.came_at, v.left_at ?? now())
      const d = day(date)
      // Har bir oraliq alohida yaxlitlanadi, kunlik jami ko'rsatilgan qatorlarning yig'indisiga teng bo'ladi
      const minutes = Math.floor(spent / 60)
      const earned = Math.round((spent * v.rate) / 3600)
      d.visits.push({ from: v.came_at.slice(11, 16), to: v.left_at && !lost ? v.left_at.slice(11, 16) : null, lost, minutes, earned })
      d.minutes += minutes
      d.time += earned
    }
    for (const s of sales.filter((s) => s.user_id === u.id)) {
      const d = day(s.day)
      d.sales++
      d.revenue += s.total
      d.items += s.items
      d.bonus += (s.total * s.staff_percent) / 100 + s.items * s.staff_item
    }
    const list = [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
      .map(({ time, bonus, ...d }) => ({ ...d, earned: time + Math.round(bonus) }))
    const earned = list.reduce((a, d) => a + d.earned, 0)
    // Soatbay yoki foizli bo'lmagan va shu davrda hisoblanmagan xodimda kunlik qator kerak emas
    const counted = u.pay_type !== 'oylik' || earned > 0
    const got = paid.find((p) => p.employee_id === u.id)?.amount ?? 0
    if (!u.active && !earned && !got) return []
    return [{
      user_id: u.id, full_name: u.full_name, pay_type: u.pay_type, salary: u.salary, hour_rate: u.hour_rate, percent: u.percent, item_rate: u.item_rate,
      items: list.reduce((a, d) => a + d.items, 0),
      minutes: list.reduce((a, d) => a + d.minutes, 0), revenue: list.reduce((a, d) => a + d.revenue, 0),
      earned, paid: got, days: counted ? list : []
    }]
  })
}
