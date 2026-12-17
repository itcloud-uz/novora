import { useEffect, useRef, useState } from 'react'
import type { KitchenOrder, KitchenProduct, User } from '../../../shared/types'
import { ProductPic } from '../menuPhotos'
import { BakeForm } from './Products'
import { fmtSold } from '../../../shared/units'
import { api, isoDate, Tabs, useAction, useData, useUi } from '../ui'

const COLUMNS: { status: KitchenOrder['status']; title: string }[] = [
  { status: 'yangi', title: 'Yangi' },
  { status: 'tayyorlanmoqda', title: 'Tayyorlanmoqda' },
  { status: 'tayyor', title: 'Tayyor' }
]

/** Oshxona paneli: /oshxona manzilida alohida sahifa. PIN bilan kiriladi, faqat buyurtmalar ko'rinadi (narxsiz). */
export function Kitchen() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    api<boolean>('kitchen.enabled').then(setEnabled, () => setEnabled(false))
    api<{ user: User | null }>('auth.state').then((s) => setUser(s.user), () => setUser(null))
  }, [])
  if (user === undefined || enabled === undefined) return null
  if (!enabled) return <div className="login"><div className="pinpad"><h1>NOVORA Oshxona</h1><p className="muted">Oshxona paneli o'chirilgan. Admin saytidagi Xodimlar bo'limidan yoqiladi.</p></div></div>
  if (!user) return <KitchenPin onDone={setUser} />
  return <Board user={user} onLogout={async () => { await api('auth.logout'); setUser(null) }} />
}

function KitchenPin({ onDone }: { onDone: (u: User) => void }) {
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
      onDone(await api<User>('kitchen.pin', next))
    } catch (e) {
      toast((e as Error).message, 'error')
      setPin('')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="login">
      <div className="pinpad">
        <h1>NOVORA Oshxona</h1>
        <p className="muted">PIN kodingizni kiriting</p>
        <div className="dots" aria-label={`${pin.length} ta raqam kiritildi`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} disabled={busy} onClick={() => press(d)}>{d}</button>)}
          <span />
          <button disabled={busy} onClick={() => press('0')}>0</button>
          <button aria-label="O'chirish" onClick={() => setPin((p) => p.slice(0, -1))}>⌫</button>
        </div>
      </div>
    </div>
  )
}

/** Yangi buyurtma kelganda qisqa signal */
function beep() {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    osc.frequency.value = 880
    osc.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.25)
  } catch { /* ovoz bo'lmasa ham ishlayveradi */ }
}

function Board({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [orders] = useData<KitchenOrder[]>([], 'kitchen.orders')
  const { changed, confirm } = useUi()
  const { act, busy } = useAction()
  const seen = useRef<Set<number> | null>(null)
  const [view, setView] = useState<'orders' | 'bake'>('orders')

  // Buyurtmalar o'zi yangilanib turadi
  useEffect(() => {
    const t = setInterval(changed, 5000)
    return () => clearInterval(t)
  }, [changed])

  useEffect(() => {
    const ids = new Set(orders.map((o) => o.id))
    if (seen.current && orders.some((o) => !seen.current!.has(o.id))) beep()
    if (orders.length || seen.current) seen.current = ids
  }, [orders])

  const move = async (o: KitchenOrder) => {
    // Omborda yetmasa ogohlantiriladi, xodim baribir davom ettira oladi
    if (o.status === 'tayyorlanmoqda' && o.shortage.length &&
      !(await confirm(`Omborda yetmayapti:\n${o.shortage.join('\n')}\n\nBaribir tayyor deb belgilansinmi?`))) return
    const name = o.status === 'yangi' ? 'kitchen.start' : o.status === 'tayyorlanmoqda' ? 'kitchen.ready' : 'kitchen.reopen'
    return act(() => api(name, o.id))
  }
  const late = (o: KitchenOrder) => o.status !== 'tayyor' && (o.ready_date < isoDate() ||
    (o.ready_date === isoDate() && !!o.ready_time && o.ready_time < new Date().toTimeString().slice(0, 5)))

  return (
    <div className="kitchen">
      <header className="kitchen-bar">
        <b>NOVORA · Oshxona</b>
        <Tabs value={view} onChange={setView} tabs={[['orders', 'Buyurtmalar'], ['bake', 'Pishirish']]} />
        {view === 'orders' && <span className="muted">{orders.filter((o) => o.status !== 'tayyor').length} ta buyurtma tayyorlanishi kerak</span>}
        <span className="grow" />
        <span>{user.full_name}</span>
        <button onClick={onLogout}>Chiqish</button>
      </header>
      {view === 'bake' ? <BakeBoard /> : <div className="kitchen-cols">
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => o.status === col.status)
          return (
            <section key={col.status} className={`kcol ${col.status}`}>
              <h2>{col.title} <i>{list.length}</i></h2>
              {!list.length && <p className="muted">Hozircha yo'q</p>}
              {list.map((o) => (
                <article key={o.id} className="kcard">
                  <div className="ktop">
                    <b>№{o.id}{/^[\d\s+()-]+$/.test(o.customer_name) ? '' : ` · ${o.customer_name}`}</b>
                    <span className={late(o) ? 'late' : ''}>{o.ready_time ? `soat ${o.ready_time}` : ''}{o.ready_date !== isoDate() ? ` · ${o.ready_date}` : ''}</span>
                  </div>
                  <ul>{o.items.map((i) => <li key={i.name}><b>{i.name}</b> <span>{fmtSold(i.qty, i.sale_type)}</span></li>)}</ul>
                  {o.note && <p className="knote">{o.note}</p>}
                  {o.status !== 'tayyor' && o.shortage.length > 0 && (
                    <p className="kwarn"><b>Omborda yetmayapti</b>{o.shortage.map((s) => <span key={s}>{s}</span>)}</p>
                  )}
                  <button className={o.status === 'tayyor' ? '' : 'primary big'} disabled={busy} onClick={() => move(o)}>
                    {o.status === 'yangi' ? 'Boshlash' : o.status === 'tayyorlanmoqda' ? 'Tayyor' : 'Qaytarish'}
                  </button>
                </article>
              ))}
            </section>
          )
        })}
      </div>}
    </div>
  )
}

/** Pishirish: faqat mahsulot va «Pishirildi» tugmasi */
function BakeBoard() {
  const [products] = useData<KitchenProduct[]>([], 'kitchen.products')
  const [baking, setBaking] = useState<KitchenProduct | null>(null)
  return (
    <div className="bake-board">
      {!products.length && <p className="muted">Oldindan pishiriladigan mahsulot yo'q</p>}
      <div className="bake-grid">
        {products.map((p) => (
          <article key={p.id} className="bcard">
            <ProductPic name={p.name} image={p.image} />
            <div className="binfo"><b>{p.name}</b><span className="muted">Tayyor: {fmtSold(p.stock, p.sale_type)}</span></div>
            <button className="primary big" onClick={() => setBaking(p)}>Pishirildi</button>
          </article>
        ))}
      </div>
      {baking && <BakeForm product={baking} action="kitchen.bake" onClose={() => setBaking(null)} />}
    </div>
  )
}
