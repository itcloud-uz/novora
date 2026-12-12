import type { BaseUnit, InputUnit } from './units'

export type Role = 'admin' | 'cashier'
export type SaleType = 'dona' | 'vazn'
export type PrepType = 'oldindan' | 'buyurtmada'
export type PayMethod = 'naqd' | 'karta'
export type Payment = PayMethod | 'nasiya' | 'aralash'

export interface User { id: number; login: string; full_name: string; role: Role; active: number; phone: string; position: string; salary: number }

export interface UserInput { login: string; password: string; full_name: string; role: Role; phone?: string; position?: string; salary?: number; pin?: string }

/** Xodim va tanlangan oraliqdagi ishi. */
export interface Staff extends User {
  orders: number; sales: number; revenue: number; days: number; minutes: number; paid: number; shortage: number; has_pin: number
}

export interface AuthState { needsSetup: boolean; user: User | null }

export interface Ingredient {
  id: number; name: string; unit: BaseUnit; qty: number; stock_value: number; min_qty: number
  created_at: string; last_purchase: string | null; status: 'ok' | 'low' | 'out'
}

export interface Movement {
  id: number; qty: number; value: number; reason: string; created_at: string; user_name: string
  purchase_id: number | null
}

export interface RecipeItem { ingredient_id: number; qty: number; name?: string; unit?: BaseUnit }

export interface Product {
  id: number; name: string; price: number; sale_type: SaleType; prep_type: PrepType; recipe_yield: number
  items: RecipeItem[]; unit_cost: number; profit: number; stock: number; shelf_days: number
}

export interface ProductInput {
  id?: number; name: string; price: number; sale_type: SaleType; prep_type: PrepType; recipe_yield: number; items: RecipeItem[]; shelf_days?: number
}

export interface CatalogItem { id: number; name: string; price: number; sale_type: SaleType; prep_type: PrepType; stock: number; expired: number }

export interface Batch {
  id: number; product_id: number; product_name: string; sale_type: SaleType; qty: number; remaining_qty: number
  total_cost: number; created_at: string; cancelled_at: string | null; user_name: string; expires: string | null
}

export interface CartLine { productId: number; qty: number }

export interface DebtInput {
  first_name: string; last_name: string; phone: string; advance: number; advance_method: PayMethod; due_date: string
}

export interface SaleInput {
  lines: CartLine[]; payment: Payment; debt?: DebtInput; discount?: number
  /** Aralash to'lovda kartadan olinadigan qism */
  card?: number
}

export interface SaleItem { product_id: number; name: string; sale_type: SaleType; qty: number; price: number; total: number }

export interface Sale {
  id: number; total: number; paid: number; payment: Payment; created_at: string; cancelled_at: string | null
  user_name: string; items: SaleItem[]; customer: string | null; due_date: string | null
  discount: number; card_amount: number
}

export interface Debt {
  id: number; sale_id: number | null; first_name: string; last_name: string; phone: string; total: number; advance: number
  paid: number; remaining: number; due_date: string; status: 'ochiq' | 'yopilgan' | 'bekor'; created_at: string
  urgency: 'overdue' | 'soon' | 'ok'; items: string
  note: string; user_name: string | null; last_sms: string | null
}

export interface ManualDebtInput {
  first_name: string; last_name: string; phone: string; amount: number; due_date: string; note: string
  /** Qarz yozilayotganda olingan pul */
  advance?: number; advance_method?: PayMethod
}
export interface SmsPreview { text: string; phone: string; configured: boolean; last: string | null }
export interface SmsEntry { id: number; text: string; created_at: string; user_name: string }

export interface DebtPayment { id: number; amount: number; method: PayMethod; created_at: string; user_name: string }

export interface OrderInput {
  customer_name: string; phone: string; ready_date: string; advance: number; method: PayMethod; lines: CartLine[]
  note?: string; ready_time?: string; address?: string; photo?: string
}

export interface Order {
  id: number; customer_name: string; phone: string; total: number; advance: number; ready_date: string
  status: 'yangi' | 'tayyorlanmoqda' | 'topshirildi' | 'bekor'; created_at: string; user_name: string | null
  note: string; ready_time: string; address: string; has_photo: number
  items: { product_id: number; name: string; sale_type: SaleType; qty: number; price: number }[]
}

export type ExpenseCategory = 'oylik' | 'ijara' | 'kommunal' | 'boshqa'

export interface ExpenseInput {
  category: ExpenseCategory; amount: number; method: PayMethod; note: string; expense_date: string
  employee_id?: number | null
}

export interface Expense extends ExpenseInput { id: number; cancelled_at: string | null; user_name: string }

export interface WriteoffInput { kind: 'xomashyo' | 'tayyor'; id: number; qty: number; reason: string }

export interface Writeoff {
  id: number; kind: 'xomashyo' | 'tayyor'; name: string; qty: number; unit: BaseUnit; value: number
  reason: string; created_at: string; user_name: string; cancelled_at: string | null
}

export interface CashEntry { id: number; direction: 'kirim' | 'chiqim'; amount: number; method: PayMethod; source: string; note: string; created_at: string }

export interface Journal {
  entries: CashEntry[]; periods: { period: string; income: number; outcome: number }[]
  income: number; outcome: number; balance: number
}

export interface Dashboard {
  revenue: number; cost: number; expenses: number; profit: number; debt: number
  daily: { day: string; revenue: number; profit: number; expenses: number }[]
  products: { name: string; value: number }[]
  expenseTypes: { name: string; value: number }[]
  low: Ingredient[]
  today: { name: string; sale_type: SaleType; prep_type: PrepType; baked: number; sold: number; stock: number }[]
}

export interface Settings {
  shop_name: string; shop_info: string; printer: string; paper_width: '58' | '80'; reminder_days: string
  backup_dir: string; telegram_token: string; telegram_chat: string; report_time: string
  lan: '0' | '1'; max_discount: string
  sms_email: string; sms_password: string; sms_from: string; sms_text: string
}

export interface SystemInfo { backup_dir: string; last_backup: string | null; backup_error: string; urls: string[] }

export interface Shift {
  id: number; user_id: number; user_name: string; opened_at: string; opening_cash: number
  closed_at: string | null; closed_by_name: string | null; counted: number | null; expected: number | null; note: string
  /** Smena egasining shu vaqtdagi sotuvlari */
  sales: number; revenue: number; cash: number; card: number; credit: number
  /** Faqat Adminga: manbalar bo'yicha naqd harakat */
  moves?: { source: string; amount: number }[]
}

export interface Alerts {
  expiring: { name: string; qty: number; sale_type: SaleType; expires: string; expired: boolean }[]
  orders: { overdue: number; today: number }
}

export interface ShoppingRow { name: string; unit: BaseUnit; qty: number; min_qty: number; used: number; buy: number; cost: number }

export interface Customer { key: string; name: string; phone: string; orders: number; spent: number; debt: number; last: string }
export interface CustomerEvent { date: string; kind: string; amount: number; info: string }

export interface Attendance { id: number; user_name: string; came_at: string; left_at: string | null }

export interface PurchaseInput {
  name: string; qty: number; unit: InputUnit; price: number; priceMode: 'unit' | 'total'; min?: number; method: PayMethod
}

export const CATALOG = ['shakar', 'un', "yog'", 'sut', 'tuxum', 'tuz', "go'sht", 'pirpirava', 'falga']
