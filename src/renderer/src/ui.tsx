import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

declare global {
  interface Window { api?: { call: (name: string, ...args: unknown[]) => Promise<{ ok: boolean; data?: any; error?: string }> } }
}

/** Exe oynasi (Kassa) yoki brauzerdagi sayt. */
export const isDesktop = !!window.api

async function webCall(name: string, args: unknown[]): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (location.pathname.startsWith('/oshxona')) headers['X-Panel'] = 'kitchen'
    const res = await fetch('/api', { method: 'POST', headers, body: JSON.stringify({ name, args }) })
    return await res.json()
  } catch {
    return { ok: false, error: "Server bilan aloqa yo'q. NOVORA Kassa dasturi ochiq turishi kerak." }
  }
}

export async function api<T = void>(name: string, ...args: unknown[]): Promise<T> {
  const r = window.api ? await window.api.call(name, ...args) : await webCall(name, args)
  if (!r.ok) {
    // Dastur qayta ishga tushgan bo'lsa, saytdagi seans yo'qoladi
    if (!window.api && r.error === 'Avval tizimga kiring') location.reload()
    throw new Error(r.error)
  }
  return r.data as T
}

interface Ui {
  toast: (message: string, kind?: 'ok' | 'error' | 'warn') => void
  confirm: (message: string) => Promise<boolean>
  /** Ma'lumot o'zgargach, ogohlantirishlarni yangilaydi. */
  changed: () => void
  version: number
}

const UiContext = createContext<Ui>(null!)
export const useUi = () => useContext(UiContext)

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: string }[]>([])
  const [ask, setAsk] = useState<{ message: string; resolve: (v: boolean) => void } | null>(null)
  const [version, setVersion] = useState(0)

  const toast = useCallback<Ui['toast']>((message, kind = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.filter((x) => x.message !== message), { id, message, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'ok' ? 2500 : 7000)
  }, [])
  const confirm = useCallback((message: string) => new Promise<boolean>((resolve) => setAsk({ message, resolve })), [])
  const changed = useCallback(() => setVersion((v) => v + 1), [])
  // Exe va saytdagi o'zgarishlar bir-birida ko'rinishi uchun
  useEffect(() => {
    const timer = setInterval(changed, 15_000)
    window.addEventListener('focus', changed)
    return () => { clearInterval(timer); window.removeEventListener('focus', changed) }
  }, [changed])
  const answer = (v: boolean) => { ask?.resolve(v); setAsk(null) }

  return (
    <UiContext.Provider value={{ toast, confirm, changed, version }}>
      {children}
      {ask && (
        <Modal title="Tasdiqlang" onClose={() => answer(false)}>
          <p className="pre">{ask.message}</p>
          <div className="actions">
            <button onClick={() => answer(false)}>Yo'q</button>
            <button className="primary" autoFocus onClick={() => answer(true)}>Ha</button>
          </div>
        </Modal>
      )}
      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>{t.message}</div>)}
      </div>
    </UiContext.Provider>
  )
}

/** Ma'lumotni yuklaydi; reload() bilan yangilanadi. */
export function useData<T>(initial: T, name: string, ...args: unknown[]): [T, () => void] {
  const { toast, version } = useUi()
  const [data, setData] = useState<T>(initial)
  const [tick, setTick] = useState(0)
  const key = JSON.stringify(args)
  useEffect(() => {
    let alive = true
    api<T>(name, ...args).then((d) => alive && setData(d), (e) => alive && toast(e.message, 'error'))
    return () => { alive = false }
  }, [name, key, tick, version])
  return [data, useCallback(() => setTick((t) => t + 1), [])]
}

/** Amalni bajaradi, xatoni ko'rsatadi. Muvaffaqiyatli bo'lsa true. */
export function useAction() {
  const { toast, changed } = useUi()
  const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
    setBusy(true)
    try {
      await fn()
      if (success) toast(success)
      changed()
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { act, busy }
}

export function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="overlay">
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <header><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Yopish">✕</button></header>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

/** Matn sifatida saqlanadigan son maydoni: bo'sh joy va vergulni qabul qiladi. */
export const num = (s: string) => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : NaN
}
export const money = (s: string) => Math.round(num(s || '0'))

export function Input(props: React.InputHTMLAttributes<HTMLInputElement> & { value: string; onValue: (v: string) => void }) {
  const { onValue, ...rest } = props
  return <input {...rest} onChange={(e) => onValue(e.target.value)} />
}

export function Num(props: Parameters<typeof Input>[0]) {
  return <Input inputMode="decimal" {...props} onValue={(v) => /^[\d\s.,]*$/.test(v) && props.onValue(v)} />
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: [T, string][] }) {
  return (
    <div className="tabs">
      {tabs.map(([id, label]) => <button key={id} className={value === id ? 'on' : ''} onClick={() => onChange(id)}>{label}</button>)}
    </div>
  )
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode[]; empty?: string }) {
  return (
    <div className="table">
      <table>
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{children.length ? children : <tr><td colSpan={head.length} className="muted">{empty ?? "Hozircha ma'lumot yo'q"}</td></tr>}</tbody>
      </table>
    </div>
  )
}

/** Excel ochadigan CSV fayl yuklab beradi. */
export function exportCsv(name: string, head: string[], rows: (string | number | null)[][]): void {
  const cell = (v: string | number | null) => {
    let s = String(v ?? '')
    // Matn formula sifatida bajarilib ketmasin
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  const text = [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }))
  link.download = `${name}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

export const isoDate = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export type Range = { preset: 'bugun' | 'hafta' | 'oy' | 'oraliq'; from: string; to: string }

export function rangeOf(preset: Range['preset']): Range {
  const d = new Date()
  const to = isoDate(d)
  if (preset === 'hafta') d.setDate(d.getDate() - 6)
  if (preset === 'oy') d.setDate(1)
  return { preset, from: isoDate(d), to }
}

export function RangeFilter({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="range">
      <Tabs value={value.preset} onChange={(p) => onChange(p === 'oraliq' ? { ...value, preset: p } : rangeOf(p))}
        tabs={[['bugun', 'Bugun'], ['hafta', 'Hafta'], ['oy', 'Oy'], ['oraliq', 'Oraliq']]} />
      {value.preset === 'oraliq' && (
        <>
          <input type="date" aria-label="Boshlanish" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
          <input type="date" aria-label="Tugash" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
        </>
      )}
    </div>
  )
}
