import { useEffect, useState, type FormEvent } from 'react'
import type { Settings as Values, SystemInfo } from '../../../shared/types'
import { api, Field, Input, Num, useAction, useData, useUi } from '../ui'

export function Settings() {
  const [values, setValues] = useState<Values | null>(null)
  const [printers] = useData<string[]>([], 'settings.printers')
  const [info] = useData<SystemInfo | null>(null, 'settings.info')
  const { act, busy } = useAction()
  useEffect(() => { api<Values>('settings.get').then(setValues) }, [])
  if (!values) return null
  const set = (patch: Partial<Values>) => setValues({ ...values, ...patch })
  const save = () => act(() => api('settings.save', values), 'Sozlamalar saqlandi')
  const submit = (e: FormEvent) => { e.preventDefault(); save() }

  return (
    <section>
      <header className="page"><h1>Sozlamalar</h1></header>
      <form className="panel" onSubmit={submit}>
        <h3>Do'kon va chek</h3>
        <div className="grid2">
          <Field label="Do'kon nomi"><Input value={values.shop_name} onValue={(shop_name) => set({ shop_name })} /></Field>
          <Field label="Chek pastidagi matn"><Input value={values.shop_info} onValue={(shop_info) => set({ shop_info })} /></Field>
          <Field label="Chek printeri">
            <select value={values.printer} onChange={(e) => set({ printer: e.target.value })}>
              <option value="">Har safar so'ralsin</option>
              {printers.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Qog'oz eni">
            <select value={values.paper_width} onChange={(e) => set({ paper_width: e.target.value as '58' | '80' })}>
              <option value="58">58 mm</option><option value="80">80 mm</option>
            </select>
          </Field>
          <Field label="Qarz muddatidan necha kun oldin eslatilsin"><Num value={values.reminder_days} onValue={(reminder_days) => set({ reminder_days })} /></Field>
          <Field label="Xodim bera oladigan eng katta chegirma (%)"><Num value={values.max_discount} onValue={(max_discount) => set({ max_discount })} /></Field>
        </div>
        <div className="actions">
          <button type="button" disabled={busy} onClick={async () => (await save()) && act(() => api('settings.testPrint'), 'Sinov cheki yuborildi')}>
            Sinov cheki chiqarish
          </button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>

      <form className="panel" onSubmit={submit}>
        <h3>Telegram hisobot</h3>
        <p className="muted">
          Telegramda @BotFather orqali bot yarating va tokenini kiriting. O'zingizning botingizga biror xabar yozing,
          chat ID sifatida o'z Telegram ID raqamingizni kiriting (@userinfobot ko'rsatadi). Hisobotda savdo, foyda va qarz summalari bo'ladi.
        </p>
        <div className="grid2">
          <Field label="Bot tokeni"><Input type="password" autoComplete="off" value={values.telegram_token} onValue={(telegram_token) => set({ telegram_token })} /></Field>
          <Field label="Chat ID"><Input value={values.telegram_chat} onValue={(telegram_chat) => set({ telegram_chat })} /></Field>
          <Field label="Har kuni yuborish vaqti"><input type="time" required value={values.report_time} onChange={(e) => set({ report_time: e.target.value })} /></Field>
        </div>
        <p className="muted">Hisobot faqat Kassa dasturi ochiq va internet bor paytda yuboriladi.</p>
        <div className="actions">
          <button type="button" disabled={busy} onClick={async () => (await save()) && act(() => api('telegram.test'), 'Hisobot yuborildi')}>Hozir yuborib ko'rish</button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>

      <form className="panel" onSubmit={submit}>
        <h3>SMS (Eskiz.uz)</h3>
        <p className="muted">
          eskiz.uz saytida ro'yxatdan o'ting, balansni to'ldiring va kabinetdagi API login (email) va parolini kiriting.
          SMS matni Eskiz kabinetida shablon sifatida tasdiqlangan bo'lishi kerak.
        </p>
        <div className="grid2">
          <Field label="Eskiz email"><Input autoComplete="off" value={values.sms_email} onValue={(sms_email) => set({ sms_email })} /></Field>
          <Field label="Eskiz paroli"><Input type="password" autoComplete="new-password" value={values.sms_password} onValue={(sms_password) => set({ sms_password })} /></Field>
          <Field label="Yuboruvchi nomi (nik)"><Input value={values.sms_from} onValue={(sms_from) => set({ sms_from })} /></Field>
        </div>
        <Field label="SMS matni: {ism}, {summa}, {muddat}, {dokon} o'rniga qiymat qo'yiladi">
          <textarea rows={3} value={values.sms_text} onChange={(e) => set({ sms_text: e.target.value })} />
        </Field>
        <div className="actions"><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>

      <form className="panel" onSubmit={submit}>
        <h3>Telefondan kirish</h3>
        <label className="check">
          <input type="checkbox" checked={values.lan === '1'} onChange={(e) => set({ lan: e.target.checked ? '1' : '0' })} />
          Do'kon Wi-Fi tarmog'idagi qurilmalardan saytni ochishga ruxsat berish
        </label>
        <p className="muted">
          Ulanish shifrlanmaydi: faqat parol qo'yilgan o'z Wi-Fi tarmog'ingizda yoqing va kuchli parol ishlating.
          Windows ruxsat so'rasa, "Private networks" ni tanlang.
        </p>
        {values.lan === '1' && info?.urls.map((u) => <p key={u}>Telefon brauzerida oching: <b>{u}</b></p>)}
        <div className="actions"><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>

      <form className="panel" onSubmit={submit}>
        <h3>Zaxira nusxa</h3>
        <p className="muted">Har kuni avtomatik nusxa olinadi, oxirgi 30 tasi saqlanadi. Eng ishonchlisi: fleshka yoki boshqa disk.</p>
        <Field label="Zaxira papkasi (bo'sh bo'lsa, dastur papkasi)">
          <Input value={values.backup_dir} placeholder={info?.backup_dir} onValue={(backup_dir) => set({ backup_dir })} />
        </Field>
        {info && <p>Oxirgi nusxa: <b>{info.last_backup ?? "hali yo'q"}</b></p>}
        {info?.backup_error && <p className="neg">Nusxa olinmadi: {info.backup_error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Saqlash</button></div>
        <Restore />
      </form>

      <Recovery />
    </section>
  )
}

function Restore() {
  const [busy, setBusy] = useState(false)
  const { confirm, toast } = useUi()
  const restore = async (file: File) => {
    if (!(await confirm(`Hozirgi barcha ma'lumotlar "${file.name}" nusxasidagi bilan almashtiriladi. Davom etilsinmi?`))) return
    setBusy(true)
    try {
      const res = await fetch('/restore', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
      const r = await res.json()
      if (!r.ok) throw new Error(r.error)
      location.reload()
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
    }
  }
  return (
    <>
      <p><a href="/backup" download>Hozirgi nusxani yuklab olish</a></p>
      <Field label="Nusxadan tiklash (.db fayl)">
        <input type="file" accept=".db" disabled={busy} onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) restore(file)
        }} />
      </Field>
    </>
  )
}

function Recovery() {
  const [code, setCode] = useState('')
  const { act, busy } = useAction()
  return (
    <div className="panel">
      <h3>Parolni tiklash kodi</h3>
      <p className="muted">Admin parolini unutsangiz, shu kod bilan yangi parol qo'yasiz. Kod bir marta ishlaydi; yangisi yaratilsa, eskisi bekor bo'ladi.</p>
      {code && <p className="code">{code}</p>}
      {code && <p className="neg">Kodni hozir qog'ozga yozib oling: u qayta ko'rsatilmaydi.</p>}
      <button disabled={busy} onClick={() => act(async () => setCode(await api<string>('recovery.create')))}>Yangi tiklash kodi yaratish</button>
    </div>
  )
}
