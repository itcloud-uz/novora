import { useEffect, useState, type FormEvent } from 'react'
import type { Alerts as AlertData, AuthState, Ingredient, Role, Shift, User } from '../../shared/types'
import { fmtMoney, fmtSold } from '../../shared/units'
import { api, Field, Input, isDesktop, Modal, useData, useUi } from './ui'
import { Dashboard } from './pages/Dashboard'
import { Pos } from './pages/Pos'
import { Products } from './pages/Products'
import { Stock } from './pages/Stock'
import { Finance, Sales } from './pages/Finance'
import { StaffPage } from './pages/Staff'
import { Suppliers } from './pages/Suppliers'
import { CashPage } from './pages/CashFlow'

const PAGES = [
  { id: 'dashboard', title: 'Dashboard', roles: ['admin'], view: Dashboard },
  { id: 'pos', title: 'Kassa', roles: ['admin', 'cashier'], view: Pos },
  { id: 'products', title: 'Maxsulotlar', roles: ['admin'], view: Products },
  { id: 'stock', title: 'Ombor', roles: ['admin'], view: Stock },
  { id: 'suppliers', title: "Ta'minotchilar", roles: ['admin'], view: Suppliers },
  { id: 'cash', title: 'Kassa', roles: ['admin'], view: CashPage },
  { id: 'finance', title: 'Moliya', roles: ['admin'], view: Finance },
  { id: 'staff', title: 'Xodimlar', roles: ['admin'], view: StaffPage },
  { id: 'sales', title: 'Sotuvlar', roles: ['admin'], view: Sales }
] as const

// Exe — xodimlarning kundalik ishi; qolgan bo'limlar saytda (zakazlar Moliya, kassirlar hisobi Moliya ichida)
const DESKTOP = ['pos']
const AVAILABLE = PAGES.filter((p) => (isDesktop ? DESKTOP.includes(p.id) : p.id !== 'pos'))

export function App() {
  const [state, setState] = useState<AuthState | null>(null)
  const refresh = () => api<AuthState>('auth.state').then(setState)
  useEffect(() => {
    refresh()
    // Admin saytda yaratilgan bo'lsa, exe oynasi ham yangilanadi
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  if (!state) return null
  if (!state.user) return <Login setup={state.needsSetup} onDone={refresh} />
  return <Shell user={state.user} onLogout={async () => { await api('auth.logout'); refresh() }} />
}

function Login({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const { toast } = useUi()
  const [login, setLogin] = useState(setup ? 'admin' : '')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [forgot, setForgot] = useState(false)
  const [code, setCode] = useState('')
  // Kassada odatda PIN so'raladi; Admin login va parol bilan kiradi
  const [byLogin, setByLogin] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      if (setup) await api('auth.setup', { login, password, full_name: fullName })
      else {
        if (forgot) await api('auth.recover', login, code, password)
        await api('auth.login', login, password)
      }
      onDone()
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }
  if (isDesktop && !setup && !forgot && !byLogin) return <PinPad onDone={onDone} onLogin={() => setByLogin(true)} />
  return (
    <div className="login">
      <form onSubmit={submit}>
        <h1>NOVORA{isDesktop && ' Kassa'}</h1>
        <p className="muted">{setup ? 'Birinchi ishga tushirish: Admin yarating' : forgot ? 'Admin parolini tiklash' : 'Tizimga kiring'}</p>
        {setup && <Field label="Ism"><Input value={fullName} onValue={setFullName} /></Field>}
        <Field label="Login"><Input value={login} onValue={setLogin} autoFocus={!setup} /></Field>
        {forgot && <Field label="Tiklash kodi"><Input value={code} onValue={setCode} required /></Field>}
        <Field label={forgot ? 'Yangi parol' : 'Parol'}><Input id="password" type="password" value={password} onValue={setPassword} autoFocus={setup} /></Field>
        <button className="primary big" disabled={!login}>{setup ? 'Yaratish' : forgot ? 'Parolni almashtirish' : 'Kirish'}</button>
        {isDesktop && !setup && !forgot && <button type="button" className="link" onClick={() => setByLogin(false)}>PIN bilan kirish</button>}
        {!setup && <button type="button" className="link" onClick={() => { setForgot(!forgot); setPassword('') }}>
          {forgot ? 'Orqaga' : 'Admin parolini unutdim'}
        </button>}
      </form>
    </div>
  )
}

function PinPad({ onDone, onLogin }: { onDone: () => void; onLogin: () => void }) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const { toast } = useUi()
  const press = async (digit: string) => {
    if (busy || pin.length >= 4) return
    const next = pin + digit
    setPin(next)
    if (next.length < 4) return
    setBusy(true)
    try {
      await api('auth.pin', next)
      onDone()
    } catch (e) {
      toast((e as Error).message, 'error')
      setPin('')
    } finally {
      setBusy(false)
    }
  }
  const erase = () => setPin((p) => p.slice(0, -1))
  // Klaviaturadan ham yozish mumkin
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') erase()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="login">
      <div className="pinpad">
        <h1>NOVORA Kassa</h1>
        <p className="muted">PIN kodingizni kiriting</p>
        <div className="dots" aria-label={`${pin.length} ta raqam kiritildi`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} disabled={busy} onClick={() => press(d)}>{d}</button>)}
          <span />
          <button disabled={busy} onClick={() => press('0')}>0</button>
          <button aria-label="O'chirish" onClick={erase}>⌫</button>
        </div>
        <button className="link" onClick={onLogin}>Admin kirishi</button>
      </div>
    </div>
  )
}

function EndWork({ userId, onClose, onDone }: { userId: number; onClose: () => void; onDone: () => void }) {
  const [shift] = useData<Shift | null>(null, 'shift.current')
  const mine = shift?.user_id === userId ? shift : null
  const [busy, setBusy] = useState(false)
  const { toast } = useUi()
  const end = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api('work.end')
      onDone()
    } catch (err) {
      toast((err as Error).message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="Ishni tugatish" onClose={onClose}>
      <form onSubmit={end}>
        {mine && (
          <>
            <p className="total">Bugungi savdo: {fmtMoney(mine.revenue)} ({mine.sales} ta chek)</p>
            <p>Naqd: {fmtMoney(mine.cash)} · Karta: {fmtMoney(mine.card)} · Nasiya: {fmtMoney(mine.credit)}</p>
          </>
        )}
        <p className="muted">Hisobot Adminga o'zi yuboriladi.</p>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy} autoFocus>Tugatish</button></div>
      </form>
    </Modal>
  )
}

function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const pages = AVAILABLE.filter((p) => (p.roles as readonly Role[]).includes(user.role))
  const [page, setPage] = useState<string>(pages[0]?.id ?? '')
  const current = pages.find((p) => p.id === page) ?? pages[0]
  const [ending, setEnding] = useState(false)
  // Qarz eslatmasi bosilganda Moliya → Qarzdorlik ochiladi; son oshsa sahifa qayta ochiladi
  const [toDebts, setToDebts] = useState(0)
  const open = (id: string) => {
    setToDebts(id === 'debts' ? toDebts + 1 : 0)
    setPage(id === 'debts' ? 'finance' : id)
  }
  const title = user.position || (user.role === 'admin' ? 'Admin' : 'Xodim')
  // Saytda xodim uchun bo'lim yo'q: u faqat Kassada ishlaydi
  if (!current) {
    return (
      <div className="login">
        <div className="pinpad">
          <h1>NOVORA</h1>
          <p className="muted">Xodimlar Kassa oynasida ishlaydi.</p>
          <button onClick={onLogout}>Chiqish</button>
        </div>
      </div>
    )
  }
  const View = current.view
  // Kassada bitta sahifa: yon menyu o'rniga ingichka yuqori panel
  if (isDesktop) {
    return (
      <div className="kiosk">
        <header className="kbar">
          <b className="logo">NOVORA</b>
          {user.role === 'cashier'
            ? <button className="primary" onClick={() => setEnding(true)}>Ishni tugatish</button>
            : <button onClick={onLogout}>Chiqish</button>}
          {/* Sahifaning tepa qatordagi tugmalari (Kassada: Chegirma) */}
          <div id="kbar-slot" />
          <span className="kuser"><b>{user.full_name}</b> · {title}</span>
        </header>
        <main>
          <Alerts role={user.role} onOpen={open} />
          <View user={user} />
        </main>
        {ending && <EndWork userId={user.id} onClose={() => setEnding(false)} onDone={onLogout} />}
      </div>
    )
  }
  return (
    <div className="shell">
      <nav>
        <div className="brand">NOVORA</div>
        {pages.map((p) => (
          <button key={p.id} className={p.id === current.id ? 'on' : ''} onClick={() => open(p.id)}>
            {p.title}
          </button>
        ))}
        <div className="spacer" />
        <div className="who">{user.full_name}<small>{title}</small></div>
        <button onClick={onLogout}>Chiqish</button>
      </nav>
      <main>
        <Alerts role={user.role} onOpen={open} />
        <View key={`${current.id}-${toDebts}`} user={user} startDebts={toDebts > 0} />
      </main>
    </div>
  )
}

/** Kam qolgan xomashyo, muddati kelgan qarz, zakaz va tayyor mahsulot haqida eslatma. */
function Alerts({ role, onOpen }: { role: Role; onOpen: (page: string) => void }) {
  return (
    <div className="alerts">
      {role === 'admin' && !isDesktop && <LowStock onOpen={() => onOpen('stock')} />}
      {role === 'admin' && !isDesktop && <DueDebts onOpen={() => onOpen('debts')} />}
      <DueWork role={role} onOpen={onOpen} />
    </div>
  )
}

function DueWork({ role, onOpen }: { role: Role; onOpen: (page: string) => void }) {
  const [a] = useData<AlertData | null>(null, 'alerts.get')
  if (!a) return null
  const { overdue, today } = a.orders
  const expired = a.expiring.filter((e) => e.expired)
  const soon = a.expiring.filter((e) => !e.expired)
  const list = (rows: AlertData['expiring']) => rows.map((e) => `${e.name} ${fmtSold(e.qty, e.sale_type)}`).join(', ')
  return (
    <>
      {!isDesktop && (overdue > 0 || today > 0) && (
        <button className={`alert ${overdue ? 'bad' : 'warn'}`} onClick={() => onOpen('finance')}>
          🎂 Zakazlar: {today > 0 && `bugun ${today} ta`}{today > 0 && overdue > 0 && ', '}{overdue > 0 && `${overdue} tasi kechikdi`}
        </button>
      )}
      {a.expiring.length > 0 && (
        <button className={`alert ${expired.length ? 'bad' : 'warn'}`} onClick={() => onOpen(role === 'admin' && !isDesktop ? 'products' : 'pos')}>
          ⌛ {expired.length > 0 && `Muddati o'tgan: ${list(expired)}. `}{soon.length > 0 && `Ertaga tugaydi: ${list(soon)}`}
        </button>
      )}
    </>
  )
}

function LowStock({ onOpen }: { onOpen: () => void }) {
  const [low] = useData<Ingredient[]>([], 'stock.low')
  if (!low.length) return null
  const out = low.filter((i) => i.status === 'out')
  return (
    <button className={`alert ${out.length ? 'bad' : 'warn'}`} onClick={onOpen}>
      ⚠ Omborda {out.length > 0 && `tugagan: ${out.map((i) => i.name).join(', ')}. `}
      {low.length > out.length && `kam qolgan: ${low.filter((i) => i.status === 'low').map((i) => i.name).join(', ')}`}
    </button>
  )
}

function DueDebts({ onOpen }: { onOpen: () => void }) {
  const [debts] = useData<{ urgency: string }[]>([], 'debts.list')
  const overdue = debts.filter((d) => d.urgency === 'overdue').length
  const soon = debts.filter((d) => d.urgency === 'soon').length
  if (!overdue && !soon) return null
  return (
    <button className={`alert ${overdue ? 'bad' : 'warn'}`} onClick={onOpen}>
      ⏰ Qarzlar: {overdue > 0 && `${overdue} tasining muddati o'tgan`}{overdue > 0 && soon > 0 && ', '}{soon > 0 && `${soon} tasining muddati yaqin`}
    </button>
  )
}
