import type { BaseUnit, InputUnit } from './units'

export type Role = 'admin' | 'cashier'
export type SaleType = 'dona' | 'vazn'
export type PrepType = 'oldindan' | 'buyurtmada'
export type PayMethod = 'naqd' | 'karta'
export type Payment = PayMethod | 'nasiya' | 'aralash'

export type PayType = 'oylik' | 'soat' | 'foiz' | 'dona'
export interface User { id: number; login: string; full_name: string; role: Role; active: number; phone: string; position: string; salary: number; pay_type: PayType; hour_rate: number; percent: number; item_rate: number }

export interface UserInput { login: string; password: string; full_name: string; role: Role; phone?: string; position?: string; salary?: number; pin?: string; pay_type?: PayType; hour_rate?: number; percent?: number; item_rate?: number }

/** Xodim va tanlangan oraliqdagi ishi. */
export interface Staff extends User {
  orders: number; sales: number; revenue: number; days: number; minutes: number; paid: number; shortage: number; has_pin: number
  /** Soatbay va foizli ish haqi (tanlangan oraliqda) */
  earned: number
}

export interface PayrollDay {
  date: string; minutes: number; sales: number; items: number; revenue: number; earned: number
  visits: { from: string; to: string | null; lost: boolean; minutes: number; earned: number }[]
}
export interface PayrollRow {
  user_id: number; full_name: string; pay_type: PayType; salary: number; hour_rate: number; percent: number; item_rate: number
  minutes: number; items: number; revenue: number; earned: number; paid: number; days: PayrollDay[]
}

export interface AuthState { needsSetup: boolean; user: User | null }

export interface Ingredient {
  id: number; name: string; unit: BaseUnit; qty: number; stock_value: number
  created_at: string; last_purchase: string | null; status: 'ok' | 'out'
}

export interface Movement {
  id: number; qty: number; value: number; reason: string; created_at: string; user_name: string
  purchase_id: number | null
}

export interface RecipeItem { ingredient_id: number; qty: number; name?: string; unit?: BaseUnit }

export interface Product {
  id: number; name: string; price: number; sale_type: SaleType; prep_type: PrepType; recipe_yield: number
  items: RecipeItem[]; unit_cost: number; profit: number; stock: number; shelf_days: number; image: string | null
}

export interface ProductInput {
  id?: number; name: string; price: number; sale_type: SaleType; prep_type: PrepType; recipe_yield: number; items: RecipeItem[]; shelf_days?: number; image?: string | null
}

export interface CatalogItem { id: number; name: string; price: number; sale_type: SaleType; prep_type: PrepType; stock: number; expired: number; image: string | null }

export interface Batch {
  id: number; product_id: number; product_name: string; sale_type: SaleType; qty: number; remaining_qty: number
  total_cost: number; created_at: string; cancelled_at: string | null; user_name: string; expires: string | null
}

export interface CartLine { productId: number; qty: number }

export interface DebtInput {
  first_name: string; last_name: string; phone: string; advance: number; advance_method: PayMethod; due_date: string
}

export type SaleKind = 'zal' | 'yetkazish'

export interface SaleInput {
  lines: CartLine[]; payment: Payment; debt?: DebtInput; discount?: number
  /** Sotuv turi: zal (standart, o'zi xizmat qiladi) yoki yetkazish */
  kind?: SaleKind; phone?: string; address?: string; fee?: number
  /** Aralash to'lovda kartadan olinadigan qism */
  card?: number
}

export interface SaleItem { product_id: number; name: string; sale_type: SaleType; qty: number; price: number; total: number }

export interface Sale {
  id: number; total: number; paid: number; payment: Payment; created_at: string; cancelled_at: string | null
  user_name: string; items: SaleItem[]; customer: string | null; due_date: string | null
  discount: number; card_amount: number
  kind: SaleKind; phone: string; address: string; delivery_fee: number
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

/** Atmen (bekor) qilingan buyurtma: kassadagi Cheklar ro'yxatida ko'rinadi. */
export interface CancelledOrder {
  id: number; customer_name: string; total: number; at: string; user_name: string | null
  items: { name: string; sale_type: SaleType; qty: number }[]
}

/** Oshxona ekrani uchun pishiriladigan mahsulot: narx va tannarxsiz. */
export interface KitchenProduct { id: number; name: string; sale_type: SaleType; stock: number; image: string | null }

/** Oshxona ekrani uchun zakaz: narx va to'lov ma'lumotisiz. */
export interface KitchenOrder {
  id: number; customer_name: string; ready_date: string; ready_time: string; note: string; created_at: string
  status: 'yangi' | 'tayyorlanmoqda' | 'tayyor'
  /** Omborda yetmayotgan narsalar (bo'sh bo'lsa hammasi yetarli) */
  shortage: string[]
  items: { name: string; sale_type: SaleType; qty: number }[]
}

export interface Order {
  id: number; customer_name: string; phone: string; total: number; advance: number; ready_date: string
  status: 'yangi' | 'tayyorlanmoqda' | 'tayyor' | 'topshirildi' | 'bekor'; created_at: string; user_name: string | null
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

export interface CashEntry { id: number; direction: 'kirim' | 'chiqim'; amount: number; method: PayMethod; source: string; note: string; created_at: string; cancelled_at: string | null
  category: string; supplier_id: number | null; supplier_name?: string | null
  /** Faqat tarixda: shu hisobdagi (naqd/karta) qoldiq, qo'lda yozuvni kim kiritgani va necha marta tahrirlangani */
  account_balance?: number; user_name?: string | null; edits?: number
  ref: '' | 'debt' | 'loan' | 'newloan' | 'person'; ref_id: number | null; party: string }

export interface CashChange { id: number; action: 'qoshildi' | 'tahrirlandi' | 'bekor'; before: string; after: string; created_at: string; user_name: string | null }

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

export interface ShoppingRow { name: string; unit: BaseUnit; qty: number; used: number; buy: number; cost: number }

export interface Customer { key: string; name: string; phone: string; orders: number; spent: number; debt: number; last: string }
export interface CustomerEvent { date: string; kind: string; amount: number; info: string }

export interface Attendance { id: number; user_name: string; came_at: string; left_at: string | null }

export interface PurchaseInput {
  name: string; qty: number; unit: InputUnit; price: number; priceMode: 'unit' | 'total'; method: PayMethod | 'nasiya'; supplier_id?: number | null
}

export type CashCategory = 'qarzdor' | 'boshlangich' | 'taminotchi' | 'ijara' | 'kommunal' | 'oylik' | 'boshqa'

export interface CashInput {
  direction: 'kirim' | 'chiqim'; amount: number; method: PayMethod; note: string
  category?: CashCategory; supplier_id?: number | null
  /** Qarzdorlar turi uchun: 'debt:5' (mijoz qarzi), 'loan:3' (pul qarzi) yoki 'new' (yangi qarz, ismi debtor_name) */
  debtor?: string; debtor_name?: string
  /** 'YYYY-MM-DDTHH:MM'; bo'sh bo'lsa hozirgi vaqt */
  at?: string
}

/** Kirim-chiqim tepasidagi hisoblar. Barchasi hozirgi holat (davrga bog'liq emas). */
export interface MoneySummary {
  cash: number; card: number; balance: number
  /** Biz qarzmiz */
  supplierDebt: number; loansTaken: number
  /** Bizga qarz */
  customerDebt: number; loansGiven: number
  /** Qarzdorlar bo'limidagi mahsulot qarzi */
  goodsGiven: number; goodsTaken: number
  suppliers: Supplier[]
}

/** Saqlashda `name` — ism; ro'yxatda `name` — ism va familiya birga. `products` — vergul bilan. */
export interface SupplierInput { id?: number; name: string; phone: string; note: string; last_name?: string; address?: string; products?: string }
export interface Supplier {
  id: number; name: string; phone: string; note: string; last_name: string; address: string; products: string
  bought: number; credit: number; paid: number; debt: number; last_purchase: string | null
  /** Puli hali to'lanmagan nasiya kirimlar (to'lov eng eskisini yopadi) */
  owed: SupplierPurchase[]
  /** Kirim-chiqimda ta'minotchidan olingan va unga berilgan pul */
  received: number; given: number
}
export interface LastPurchase { id: number; qty: number; total_cost: number; method: PayMethod | 'nasiya'; supplier_id: number | null; created_at: string }
export interface PurchaseRow {
  id: number; created_at: string; name: string; unit: BaseUnit; qty: number; total_cost: number; method: string
  supplier_name: string | null; user_name: string | null; cancelled_at: string | null
}
export interface SupplierPurchase { id: number; created_at: string; name: string; unit: BaseUnit; qty: number; total_cost: number; method: string }
export interface SupplierPayment { id: number; amount: number; method: PayMethod; created_at: string; cancelled_at: string | null; user_name: string }
export interface SupplierHistory { purchases: SupplierPurchase[]; payments: SupplierPayment[]; money: CashEntry[] }

export interface LoanInput { direction: 'berdik' | 'oldik'; name: string; phone: string; amount: number; method: PayMethod; note: string; due_date: string }
export interface Loan extends LoanInput { id: number; paid: number; remaining: number; created_at: string; user_name: string | null }
export interface LoanPayment { id: number; amount: number; method: PayMethod; created_at: string; cancelled_at: string | null; user_name: string }

export interface DebtorInput { id?: number; first_name: string; last_name: string; phone: string; address: string; note: string }
export interface Debtor extends DebtorInput {
  id: number
  /** Mahsulot qarzi (to'lovlar ayirilgan) va Kassadagi nasiya */
  goods_given: number; goods_taken: number; sales_debt: number
  they_owe: number; we_owe: number
  /** Oldin qarz bo'lgan va hozir to'liq yopilgan */
  settled: boolean
}
export interface DebtorItem { name: string; base: BaseUnit; qty: number; unit: InputUnit; price: number; total: number }
export interface DebtorOp {
  id: number; kind: 'berdik' | 'oldik' | 'tolov_kirim' | 'tolov_chiqim'; amount: number; method: string; note: string
  created_at: string; user_name: string | null; items: DebtorItem[]; cancelled_at: string | null
}
export interface DebtorDetail { ops: DebtorOp[]; debts: (Debt & { payments: DebtPayment[] })[] }
export interface DebtorOpInput {
  debtor_id: number; kind: 'berdik' | 'oldik'; note: string; at?: string
  items: { name: string; qty: number; unit: InputUnit; price: number }[]
}

export const CATALOG = ['shakar', 'un', "yog'", 'sut', 'tuxum', 'tuz', "go'sht", 'pirpirava', 'falga']
