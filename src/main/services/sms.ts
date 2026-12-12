// Qarzdorlarga SMS: Eskiz.uz xizmati orqali.
import { all, check, now, run, today, type DB } from '../db'
import { getSettings } from './auth'
import { listDebts } from './debts'
import type { Debt, Settings, SmsEntry, SmsPreview } from '../../shared/types'
import { fmtMoney } from '../../shared/units'

const api = () => process.env.NOVORA_ESKIZ_API || 'https://notify.eskiz.uz'

/** 998XXXXXXXXX ko'rinishiga keltiradi; raqam noto'g'ri bo'lsa bo'sh qator. */
export function smsPhone(phone: string): string {
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 9) digits = `998${digits}`
  return /^998\d{9}$/.test(digits) ? digits : ''
}

export function smsText(debt: Debt, s: Settings): string {
  const values: Record<string, string> = {
    ism: debt.first_name,
    summa: fmtMoney(debt.remaining).replace(/\s/g, ' '),
    muddat: debt.due_date.split('-').reverse().join('.'),
    dokon: s.shop_name
  }
  return s.sms_text.replace(/\{(ism|summa|muddat|dokon)\}/g, (_, key) => values[key])
}

function openDebt(db: DB, id: number): Debt {
  const d = listDebts(db).find((x) => x.id === id)
  check(d && d.status === 'ochiq', 'Ochiq qarz topilmadi')
  return d
}

export function smsPreview(db: DB, id: number): SmsPreview {
  const s = getSettings(db)
  const d = openDebt(db, id)
  return { text: smsText(d, s), phone: smsPhone(d.phone), configured: !!(s.sms_email && s.sms_password), last: d.last_sms }
}

export function smsLog(db: DB, debtId: number): SmsEntry[] {
  return all<SmsEntry>(db, `SELECT l.id, l.text, l.created_at, u.full_name AS user_name FROM sms_log l
    LEFT JOIN users u ON u.id = l.user_id WHERE l.debt_id = ? ORDER BY l.id DESC`, debtId)
}

async function post(path: string, fields: Record<string, string>, token?: string): Promise<any> {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  let res: Response
  try {
    res = await fetch(api() + path, {
      method: 'POST', body, signal: AbortSignal.timeout(15_000),
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
  } catch {
    throw new Error("SMS xizmatiga ulanib bo'lmadi. Internetni tekshiring")
  }
  const data: any = await res.json().catch(() => null)
  // Xizmat javobidagi sabab ko'rsatiladi (masalan, matn shabloni tasdiqlanmagan)
  const reason = typeof data?.message === 'string' ? `: ${data.message}` : ''
  check(res.ok, `SMS xizmati rad etdi (${res.status})${reason}`)
  return data
}

async function connect(s: Settings): Promise<string> {
  check(s.sms_email && s.sms_password, "Avval Sozlamalarda SMS xizmati login va parolini kiriting")
  const data = await post('/api/auth/login', { email: s.sms_email, password: s.sms_password })
  check(data?.data?.token, "SMS xizmatiga kirib bo'lmadi. Login va parolni tekshiring")
  return data.data.token
}

async function deliver(db: DB, s: Settings, token: string, d: Debt, text: string, userId: number): Promise<void> {
  const phone = smsPhone(d.phone)
  check(phone, `${d.first_name}: telefon raqami noto'g'ri`)
  await post('/api/message/sms/send', { mobile_phone: phone, message: text, from: s.sms_from }, token)
  run(db, 'INSERT INTO sms_log (debt_id, phone, text, user_id, created_at) VALUES (?,?,?,?,?)', d.id, phone, text, userId, now())
}

/** custom: Admin tahrirlagan matn; berilmasa shablondan tuziladi. */
export async function sendDebtSms(db: DB, id: number, userId: number, custom?: string): Promise<void> {
  const s = getSettings(db)
  const d = openDebt(db, id)
  const text = custom?.trim() || smsText(d, s)
  check(text.length <= 600, 'SMS matni juda uzun')
  await deliver(db, s, await connect(s), d, text, userId)
}

/** Muddati o'tgan va bugun hali SMS olmagan qarzdorlar. */
export const overdueTargets = (db: DB): Debt[] => listDebts(db)
  .filter((d) => d.urgency === 'overdue' && smsPhone(d.phone) && d.last_sms?.slice(0, 10) !== today())

export async function sendOverdueSms(db: DB, userId: number): Promise<{ sent: number; failed: number; error: string }> {
  const s = getSettings(db)
  const targets = overdueTargets(db)
  check(targets.length, "SMS yuboriladigan qarzdor yo'q")
  const token = await connect(s)
  let sent = 0
  let error = ''
  for (const d of targets) {
    try {
      await deliver(db, s, token, d, smsText(d, s), userId)
      sent++
    } catch (e) {
      error = (e as Error).message
    }
  }
  return { sent, failed: targets.length - sent, error }
}
