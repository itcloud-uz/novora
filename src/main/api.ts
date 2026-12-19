import { check, today, tx, type DB } from './db'
import * as auth from './services/auth'
import * as stock from './services/stock'
import * as products from './services/products'
import * as sales from './services/sales'
import * as debts from './services/debts'
import * as fin from './services/finance'
import * as money from './services/money'
import * as debtors from './services/debtors'
import * as shifts from './services/shifts'
import { payroll } from './services/payroll'
import * as reports from './services/reports'
import * as sms from './services/sms'
import type { Role, Settings, SystemInfo, User } from '../shared/types'

/** Har bir mijoz (exe oynasi yoki brauzer) o'z seansiga ega. */
export interface Session {
  user: User | null
  /** Exe oynasi */
  desktop?: boolean
  /** Boshqa qurilmadan (telefon) ulangan brauzer */
  remote?: boolean
  /** Oshxona sahifasi so'rovi (X-Panel: kitchen) */
  kitchen?: boolean
  /** PIN bilan oshxona paneliga kirgan seans: faqat oshxona amallari */
  kitchenOnly?: boolean
}

/** Fayl, printer kabi Electron'ga bog'liq amallar. */
export interface Host {
  db: () => DB
  printers: () => Promise<string[]>
  printReceipt: (saleId: number) => Promise<void>
  receiptHtml: (saleId: number) => string
  testPrint: () => Promise<void>
  info: () => SystemInfo
  /** Saqlashdan oldin tekshirish va saqlagandan keyin qo'llash */
  checkSettings: (s: Settings) => void
  applySettings: () => void
  sendReport: () => Promise<void>
}

type Handler = (user: User, ...args: any[]) => unknown
type Entry = { roles: Role[]; fn: Handler; local?: boolean }

export function createApi(host: Host) {
  const db = () => host.db()
  // Oshxona paneli ixtiyoriy: o'chiq bo'lsa zakazlar avvalgidek faqat kassada yuradi
  const kitchenOn = () => auth.getValue(db(), 'kitchen_on') === '1'
  const admin = (fn: Handler): Entry => ({ roles: ['admin'], fn })
  const staff = (fn: Handler): Entry => ({ roles: ['admin', 'cashier'], fn })
  /** Faqat shu kompyuterning o'zidan */
  const local = (entry: Entry): Entry => ({ ...entry, local: true })
  const onlyLocal = (s: Session) => check(!s.remote, 'Bu amal faqat asosiy kompyuterda bajariladi')

  /** Xodim Kassaga kirishi bilan davomat va smena o'zi boshlanadi. */
  const startWork = (s: Session, user: User) => {
    if (s.desktop && user.role === 'cashier') {
      reports.startVisit(db(), user.id)
      shifts.ensureShift(db(), user.id)
    }
    return (s.user = user)
  }

  const open: Record<string, (session: Session, ...args: any[]) => unknown> = {
    'auth.state': (s) => ({ needsSetup: !auth.hasUsers(db()), user: s.user }),
    'auth.setup': (s, u: { login: string; password: string; full_name: string }) => {
      onlyLocal(s)
      check(!auth.hasUsers(db()), 'Admin allaqachon yaratilgan')
      auth.createUser(db(), { ...u, role: 'admin' })
      return (s.user = auth.login(db(), u.login, u.password))
    },
    'auth.login': (s, login: string, password: string) => startWork(s, auth.login(db(), login, password)),
    'auth.pin': (s, pin: string) => {
      check(s.desktop, "PIN bilan faqat Kassa dasturida kiriladi")
      return startWork(s, auth.pinLogin(db(), String(pin)))
    },
    'auth.recover': (s, login: string, code: string, password: string) => {
      onlyLocal(s)
      auth.recover(db(), login, code, password)
    },
    'kitchen.enabled': () => kitchenOn(),
    'kitchen.pin': (s, pin: string) => {
      check(s.kitchen, "PIN bilan bu yerda faqat oshxona paneliga kiriladi")
      check(kitchenOn(), "Oshxona paneli o'chirilgan")
      const user = auth.pinLogin(db(), String(pin))
      check(auth.isCook(user), 'Bu PIN oshxonachiga tegishli emas')
      s.kitchenOnly = true
      return (s.user = user)
    },
    'auth.logout': (s) => { s.user = null; s.kitchenOnly = false }
  }

  const guarded: Record<string, Entry> = {
    'users.list': admin(() => auth.listUsers(db())),
    'users.create': admin((_, u) => auth.createUser(db(), u)),
    'users.update': admin((me, id, u) => auth.updateUser(db(), id, u, me.id)),
    'users.password': admin((_, id, password) => auth.setPassword(db(), id, password)),
    'users.active': admin((me, id, active) => auth.setActive(db(), id, active, me.id)),
    'staff.list': admin((_, from, to) => {
      const pay = payroll(db(), from, to)
      return auth.listStaff(db(), from, to).map((s) => ({ ...s, earned: pay.find((p) => p.user_id === s.id)?.earned ?? 0 }))
    }),
    'payroll.report': admin((_, from, to) => payroll(db(), from, to)),
    'attendance.list': admin((_, from, to) => reports.listAttendance(db(), from, to)),
    'users.pin': admin((_, id, pin) => auth.setPin(db(), id, String(pin))),
    // "Ishni tugatish": o'z smenasi yopiladi, davomat yoziladi. Hamma raqam bazadan, qo'lda hech narsa kiritilmaydi
    'work.end': staff((me) => {
      if (shifts.currentShift(db(), false)?.user_id === me.id) shifts.closeShift(db(), null, '', me.id, false)
      reports.endVisit(db(), me.id)
    }),
    'recovery.create': local(admin((me) => auth.createRecoveryCode(db(), me.id))),

    'settings.get': admin(() => auth.getSettings(db())),
    'settings.save': local(admin((_, s) => {
      host.checkSettings(s)
      tx(db(), () => auth.saveSettings(db(), s))
      host.applySettings()
    })),
    'settings.printers': admin(() => host.printers()),
    'settings.info': admin(() => host.info()),
    'settings.testPrint': admin(() => host.testPrint()),
    'telegram.test': local(admin(() => host.sendReport())),

    'stock.list': admin(() => stock.listIngredients(db())),
    'stock.low': admin(() => stock.lowStock(db())),
    'stock.purchase': admin((me, p) => stock.addPurchase(db(), p, me.id)),
    'stock.purchaseCancel': admin((me, id) => stock.cancelPurchase(db(), id, me.id)),
    'stock.purchaseUpdate': admin((_, id, qty, unit, price, extra) => stock.updatePurchase(db(), id, qty, unit, price, extra)),
    'stock.purchases': admin((_, from, to) => stock.purchaseHistory(db(), from, to)),
    'stock.lastPurchase': admin((_, id) => stock.lastPurchase(db(), id)),
    'stock.update': admin((_, id, name, min) => stock.updateIngredient(db(), id, name, min)),
    'stock.archive': admin((_, id) => stock.archiveIngredient(db(), id)),
    'stock.movements': admin((_, id) => stock.movements(db(), id)),
    'suppliers.list': admin(() => money.listSuppliers(db())),
    'suppliers.save': admin((_, s) => money.saveSupplier(db(), s)),
    'suppliers.archive': admin((_, id) => money.archiveSupplier(db(), id)),
    'suppliers.pay': admin((me, id, amount, method) => money.paySupplier(db(), id, amount, method, me.id)),
    'suppliers.paymentCancel': admin((_, id) => money.cancelSupplierPayment(db(), id)),
    'suppliers.history': admin((_, id) => money.supplierHistory(db(), id)),
    'loans.list': admin(() => money.listLoans(db())),
    'loans.add': admin((me, l) => money.addLoan(db(), l, me.id)),
    'loans.cancel': admin((_, id) => money.cancelLoan(db(), id)),
    'loans.pay': admin((me, id, amount, method) => money.payLoan(db(), id, amount, method, me.id)),
    'loans.payments': admin((_, id) => money.loanPayments(db(), id)),
    'loans.paymentCancel': admin((_, id) => money.cancelLoanPayment(db(), id)),
    'debtors.list': admin(() => debtors.listDebtors(db())),
    'debtors.save': admin((_, d) => debtors.saveDebtor(db(), d)),
    'debtors.archive': admin((_, id) => debtors.archiveDebtor(db(), id)),
    'debtors.detail': admin((_, id) => debtors.detail(db(), id)),
    'debtors.opAdd': admin((me, d) => debtors.addOp(db(), d, me.id)),
    'debtors.opUpdate': admin((me, id, d) => debtors.updateOp(db(), id, d, me.id)),
    'debtors.opCancel': admin((me, id) => debtors.cancelOp(db(), id, me.id)),
    'debtors.pay': admin((me, id, direction, amount, method) => debtors.pay(db(), id, direction, amount, method, me.id)),
    'cash.summary': admin(() => money.summary(db())),
    'cash.add': admin((me, c) => money.addCash(db(), c, me.id)),
    'cash.update': admin((me, id, c) => money.updateCash(db(), id, c, me.id)),
    'cash.history': admin((_, id) => money.cashHistory(db(), id)),
    'cash.cancel': admin((me, id) => money.cancelCash(db(), id, me.id)),
    'shopping.list': admin(() => reports.shoppingList(db())),

    'products.list': admin(() => products.listProducts(db())),
    'products.save': admin((_, p) => products.saveProduct(db(), p)),
    'products.archive': admin((_, id) => products.archiveProduct(db(), id)),
    'products.bake': admin((me, id, qty) => products.bake(db(), id, qty, me.id)),
    'batches.list': admin(() => products.listBatches(db())),
    'batches.cancel': admin((me, id) => products.cancelBatch(db(), id, me.id)),

    // Kassirga tannarx va foyda ko'rsatilmaydi
    'pos.catalog': staff(() => products.catalog(db())),
    'pos.showPics': staff(() => auth.getValue(db(), 'show_pics') !== '0'),
    'products.showPics': admin((_, on) => auth.setValue(db(), 'show_pics', on ? '1' : '0')),
    'pos.maxDiscount': staff((me) => (me.role === 'admin' ? 100 : Number(auth.getSettings(db()).max_discount))),
    'pos.sell': staff((me, input) => sales.createSale(db(), input, me.id,
      me.role === 'admin' ? 100 : Number(auth.getSettings(db()).max_discount))),
    'pos.sales': staff((me, date) => sales.listSales(db(), me.role === 'admin' ? date : today())),
    'sales.range': admin((_, from, to) => sales.listSales(db(), from, to)),
    'sales.cancelledOrders': admin((_, from, to) => fin.listCancelledOrders(db(), from, to)),
    'pos.cancel': admin((me, id) => sales.cancelSale(db(), id, me.id)),
    'pos.receipt': staff((_, id) => host.receiptHtml(id)),
    'pos.print': staff((_, id) => host.printReceipt(id)),

    // Smena faqat Kassadan ochiladi (PIN bilan kirish) va yopiladi ('work.end')
    'shift.current': staff((me) => shifts.currentShift(db(), me.role === 'admin')),
    'shift.list': admin(() => shifts.listShifts(db())),

    'debts.list': staff(() => debts.listDebts(db())),
    'debts.pay': staff((me, id, amount, method) => debts.payDebt(db(), id, amount, method, me.id)),
    'debts.payments': staff((_, id) => debts.debtPayments(db(), id)),
    'debts.add': staff((me, d) => debts.addDebt(db(), d, me.id)),
    'debts.cancel': admin((_, id) => debts.cancelDebt(db(), id)),
    'sms.preview': staff((_, id) => sms.smsPreview(db(), id)),
    'sms.log': staff((_, id) => sms.smsLog(db(), id)),
    // Xodim faqat shablon matnini yuboradi
    'sms.send': staff((me, id, text) => sms.sendDebtSms(db(), id, me.id, me.role === 'admin' ? text : undefined)),
    'sms.overdueCount': admin(() => sms.overdueTargets(db()).length),
    'sms.overdue': admin((me) => sms.sendOverdueSms(db(), me.id)),
    'customers.list': admin(() => reports.customers(db())),
    'customers.history': admin((_, key) => reports.customerHistory(db(), key)),
    'alerts.get': staff(() => reports.alerts(db())),

    'orders.list': staff(() => fin.listOrders(db())),
    'orders.photo': staff((_, id) => fin.orderPhoto(db(), id)),
    'orders.create': staff((me, o) => fin.createOrder(db(), o, me.id)),
    'orders.start': staff((_, id) => fin.startOrder(db(), id)),
    'orders.deliver': staff((me, id, payment, debt) => fin.deliverOrder(db(), id, payment, me.id, debt)),
    // Boshqa qurilma (planshet, oshxona kompyuteri) ulanishi uchun panel bilan birga tarmoq ham yoqiladi.
    // Panel o'chirilganda tarmoq faqat shu yerda yoqilgan bo'lsa o'chadi.
    'kitchen.setEnabled': local(admin((_, on) => {
      auth.setValue(db(), 'kitchen_on', on ? '1' : '0')
      const lanOn = auth.getValue(db(), 'lan') === '1'
      if (on && !lanOn) {
        auth.setValue(db(), 'lan', '1')
        auth.setValue(db(), 'lan_by_kitchen', '1')
      } else if (!on && auth.getValue(db(), 'lan_by_kitchen') === '1') {
        auth.setValue(db(), 'lan', '0')
        auth.setValue(db(), 'lan_by_kitchen', '0')
      }
      host.applySettings()
    })),
    'kitchen.orders': staff(() => fin.kitchenOrders(db())),
    'kitchen.products': staff(() => products.kitchenProducts(db())),
    'kitchen.bake': staff((me, id, qty) => products.bake(db(), id, qty, me.id)),
    'kitchen.start': staff((_, id) => fin.startOrder(db(), id)),
    'kitchen.ready': staff((_, id) => fin.readyOrder(db(), id)),
    'kitchen.reopen': staff((_, id) => fin.reopenOrder(db(), id)),
    'orders.cancel': staff((me, id) => fin.cancelOrder(db(), id, me.id)),
    'pos.cancelledOrders': staff((me, date) => fin.listCancelledOrders(db(), me.role === 'admin' ? date : today())),
    'expenses.list': admin((_, from, to) => fin.listExpenses(db(), from, to)),
    'expenses.add': admin((me, e) => fin.addExpense(db(), e, me.id)),
    'expenses.cancel': admin((_, id) => fin.cancelExpense(db(), id)),
    'writeoffs.list': admin((_, from, to) => fin.listWriteoffs(db(), from, to)),
    'writeoffs.add': admin((me, w) => fin.addWriteoff(db(), w, me.id)),
    'writeoffs.cancel': admin((me, id) => fin.cancelWriteoff(db(), id, me.id)),
    'journal.get': admin((_, from, to, group) => fin.journal(db(), from, to, group)),
    'dashboard.get': admin((_, from, to) => fin.dashboard(db(), from, to))
  }

  return async function call(session: Session, name: string, args: unknown[]): Promise<unknown> {
    if (Object.hasOwn(open, name)) return open[name](session, ...args)
    check(Object.hasOwn(guarded, name), `Noma'lum amal: ${name}`)
    // Oshxona paneliga PIN bilan kirgan xodim boshqa amallarni bajara olmaydi
    check(!session.kitchenOnly || name.startsWith('kitchen.'), "Bu amal uchun ruxsat yo'q")
    check(kitchenOn() || !session.kitchenOnly, "Oshxona paneli o'chirilgan")
    // O'chirilgan foydalanuvchining ochiq seansi ham yopiladi
    const user = session.user && auth.listUsers(db()).find((u) => u.id === session.user!.id && u.active)
    check(user, 'Avval tizimga kiring')
    const entry = guarded[name]
    check(entry.roles.includes(user.role), "Bu amal uchun ruxsat yo'q")
    if (entry.local) onlyLocal(session)
    return entry.fn(user, ...args)
  }
}
