import { useState, type FormEvent } from 'react'
import type { CashCategory, CashChange, CashEntry, Debt, Debtor, Journal, Loan, MoneySummary, PayMethod, Supplier } from '../../../shared/types'
import { fmtMoney } from '../../../shared/units'
import { dayName, PeriodSelect } from './Panel'
import { api, exportCsv, Field, Input, isoDate, Modal, money, Num, rangeOf, Table, useAction, useData, useUi } from '../ui'

const SOURCE: Record<string, string> = {
  sotuv: 'Sotuv', qarz: "Qarz to'lovi", avans: 'Avans', xarid: 'Xomashyo xaridi', rasxod: 'Rasxod', qaytarish: 'Qaytarish',
  qolda: "Qo'lda", taminotchi: "Ta'minotchiga to'lov", pulqarz: 'Pul qarzi'
}

const CATEGORY: Record<CashCategory, string> = {
  qarzdor: 'Qarzdorlar', boshlangich: "Boshlang'ich pul", taminotchi: "Ta'minotchilar", ijara: 'Ijara', kommunal: 'Kommunal', oylik: 'Oylik', boshqa: 'Boshqa'
}
const CHOICES: Record<'kirim' | 'chiqim', CashCategory[]> = {
  kirim: ['qarzdor', 'taminotchi', 'boshlangich', 'boshqa'], chiqim: ['qarzdor', 'taminotchi', 'ijara', 'kommunal', 'oylik', 'boshqa']
}
const ACCOUNT: Record<string, string> = { naqd: 'Naqd pul', karta: 'Bank kartasi' }

const sourceOf = (e: CashEntry) => e.source !== 'qolda' ? SOURCE[e.source] ?? e.source
  : e.category === 'taminotchi' ? (e.direction === 'kirim' ? "Ta'minotchidan" : "Ta'minotchiga")
    : CATEGORY[e.category as CashCategory] ?? SOURCE.qolda
const noteOf = (e: CashEntry) => [e.supplier_name || e.party, e.note].filter(Boolean).join(': ')

/** Hisoblar (plastik kartalar), barcha pul harakati tarixi va qo'lda kirim/chiqim. */
/** Saytdagi «Kassa» bo'limi: pul hisoblari va kirim-chiqim. */
export function CashPage() {
  return (
    <section>
      <header className="page"><h1>Kassa</h1></header>
      <CashFlow />
    </section>
  )
}

function CashFlow() {
  const [range, setRange] = useState(rangeOf('oy'))
  const [side, setSide] = useState<'hammasi' | 'kirim' | 'chiqim'>('hammasi')
  const [account, setAccount] = useState<'hammasi' | 'naqd' | 'karta'>('hammasi')
  const [j] = useData<Journal>({ entries: [], periods: [], income: 0, outcome: 0, balance: 0 }, 'journal.get', range.from, range.to, 'day')
  const [form, setForm] = useState<{ direction: 'kirim' | 'chiqim'; entry?: CashEntry } | null>(null)
  const [changes, setChanges] = useState<CashEntry | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()

  const inAccount = j.entries.filter((e) => account === 'hammasi' || e.method === account)
  const shown = inAccount.filter((e) => side === 'hammasi' || e.direction === side)
  const total = (list: CashEntry[], direction: string) => list.filter((e) => e.direction === direction).reduce((a, e) => a + e.amount, 0)
  const income = account === 'hammasi' ? j.income : total(inAccount, 'kirim')
  const outcome = account === 'hammasi' ? j.outcome : total(inAccount, 'chiqim')
  const days = [...new Set(shown.map((e) => e.created_at.slice(0, 10)))]

  return (
    <>
      <div className="toolbar">
        <button className="money-btn in" onClick={() => setForm({ direction: 'kirim' })}>+ Kirim</button>
        <button className="money-btn out" onClick={() => setForm({ direction: 'chiqim' })}>+ Chiqim</button>
      </div>
      <Cards />
      <div className="history">
        <div className="history-head">
          <h3>Tarix</h3>
          <select aria-label="Turi" value={side} onChange={(e) => setSide(e.target.value as typeof side)}>
            <option value="hammasi">Hammasi</option><option value="kirim">Faqat kirim</option><option value="chiqim">Faqat chiqim</option>
          </select>
          <select aria-label="Hisob" value={account} onChange={(e) => setAccount(e.target.value as typeof account)}>
            <option value="hammasi">Barcha hisob</option><option value="naqd">Naqd pul</option><option value="karta">Bank kartasi</option>
          </select>
          <PeriodSelect value={range} onChange={setRange} />
          <button onClick={() => exportCsv(`kirim-chiqim-${range.from}-${range.to}`, ['Sana', 'Turi', 'Izoh', 'Hisob', 'Kirim', 'Chiqim'],
            shown.map((e) => [e.created_at, sourceOf(e), noteOf(e), ACCOUNT[e.method],
              e.direction === 'kirim' ? e.amount : 0, e.direction === 'chiqim' ? e.amount : 0]))}>Excel</button>
        </div>
        <div className="history-totals">
          <div><small>Kirim</small><b className="pos">+{fmtMoney(income)}</b></div>
          <div><small>Chiqim</small><b className="neg">−{fmtMoney(outcome)}</b></div>
          <div><small>Farq</small><b>{fmtMoney(income - outcome)}</b></div>
        </div>
        {days.length === 0 && <p className="muted history-empty">Bu davrda yozuv yo'q.</p>}
        {days.map((day) => {
          const list = shown.filter((e) => e.created_at.startsWith(day))
          return (
            <div key={day}>
              <div className="history-day">
                <b>{dayName(day)}</b>
                <span>
                  {total(list, 'kirim') > 0 && <em className="pos">+{fmtMoney(total(list, 'kirim'))}</em>}
                  {total(list, 'chiqim') > 0 && <em className="neg">−{fmtMoney(total(list, 'chiqim'))}</em>}
                </span>
              </div>
              {list.map((e) => (
                <div key={e.id} className={`op${e.cancelled_at ? ' cancelled' : ''}`}>
                  <i className={`op-icon ${e.direction}`} aria-label={e.direction}>{e.direction === 'kirim' ? '↓' : '↑'}</i>
                  <div className="op-text">
                    <b>{sourceOf(e)}{noteOf(e) && <span> — {noteOf(e)}</span>}</b>
                    <small>
                      {e.created_at.slice(11, 16)} · {ACCOUNT[e.method]}{e.user_name && ` · ${e.user_name}`}
                      {e.cancelled_at && ' · bekor qilingan'}
                      {!!e.edits && <button className="link" onClick={() => setChanges(e)}>tahrirlangan ({e.edits})</button>}
                    </small>
                  </div>
                  {e.source === 'qolda' && !e.cancelled_at && (
                    <div className="op-actions">
                      <button onClick={() => setForm({ direction: e.direction, entry: e })}>Tahrirlash</button>
                      <button onClick={async () => (await confirm(`${sourceOf(e)}: ${fmtMoney(e.amount)} bekor qilinsinmi?`))
                        && act(() => api('cash.cancel', e.id), 'Bekor qilindi')}>Bekor qilish</button>
                    </div>
                  )}
                  <div className="op-sum">
                    <b className={e.direction === 'kirim' ? 'pos' : 'neg'}>{e.direction === 'kirim' ? '+' : '−'}{fmtMoney(e.amount)}</b>
                    <small>qoldiq: {fmtMoney(e.account_balance ?? 0)}</small>
                  </div>
                </div>
              ))}
            </div>
          )
        })}
      </div>
      {form && <CashForm {...form} onClose={() => setForm(null)} />}
      {changes && <Changes entry={changes} onClose={() => setChanges(null)} />}
    </>
  )
}

const ACTION: Record<CashChange['action'], string> = { qoshildi: 'Kiritildi', tahrirlandi: 'Tahrirlandi', bekor: 'Bekor qilindi' }

function Changes({ entry, onClose }: { entry: CashEntry; onClose: () => void }) {
  const [rows] = useData<CashChange[]>([], 'cash.history', entry.id)
  return (
    <Modal title="O'zgarishlar tarixi" onClose={onClose} wide>
      <Table head={['Qachon', 'Kim', 'Amal', 'Oldin', 'Keyin']}>
        {rows.map((r) => (
          <tr key={r.id}><td>{r.created_at.slice(0, 16)}</td><td>{r.user_name}</td><td>{ACTION[r.action]}</td><td>{r.before || '—'}</td><td>{r.after || '—'}</td></tr>
        ))}
      </Table>
    </Modal>
  )
}

type Line = [string, number]

/** Plastik karta ko'rinishidagi hisob. */
function PlasticCard({ tone, title, kind, value, lines, holder = 'NOVORA' }: {
  tone: string; title: string; kind: string; value: number; lines?: Line[]; holder?: string
}) {
  return (
    <div className={`pcard ${tone}`}>
      <div className="pcard-top"><span>{title}</span><small>{kind}</small></div>
      <div className="pcard-chip"><i aria-hidden /><s aria-hidden>)))</s></div>
      <b className="pcard-sum">{fmtMoney(value)}</b>
      <div className="pcard-lines">
        {lines ? lines.map(([label, v]) => <span key={label}>{label}<em>{fmtMoney(v)}</em></span>) : <span className="pcard-number" aria-hidden>•••• •••• •••• ••••</span>}
      </div>
      <div className="pcard-holder">{holder}</div>
    </div>
  )
}

/** Hozirgi holat: kassa, karta, qarzlar, balans va har bir ta'minotchi. Qarzlar qizil. */
function Cards() {
  const [s] = useData<MoneySummary | null>(null, 'cash.summary')
  if (!s) return null
  return (
    <>
      <div className="pcards main">
        <PlasticCard tone="cash" title="Naqd kassa" kind="NAQD" value={s.cash} />
        <PlasticCard tone="bank" title="Bank kartasi" kind="BANK" value={s.card} />
        <PlasticCard tone="total" title="Korxona balansi" kind="BALANS" value={s.balance}
          lines={[['Pul (naqd + karta)', s.cash + s.card], ['Qarzlar farqi', s.balance - s.cash - s.card]]} />
      </div>
      <div className="pcards">
        <PlasticCard tone="debt" title="Kredit: olgan qarzlarimiz" kind="QARZ" value={s.supplierDebt + s.loansTaken + s.goodsTaken}
          lines={[["Ta'minotchilarga", s.supplierDebt], ['Pul qarzi', s.loansTaken], ['Mahsulot qarzi', s.goodsTaken]]} />
        <PlasticCard tone="debt" title="Bergan qarzlarimiz" kind="QARZ" value={s.customerDebt + s.loansGiven + s.goodsGiven}
          lines={[['Mijozlarda', s.customerDebt], ['Pul qarzi', s.loansGiven], ['Mahsulot qarzi', s.goodsGiven]]} />
        {s.suppliers.map((x) => (
          <PlasticCard key={x.id} tone={x.debt > 0 ? 'debt' : 'bank'} title={x.debt < 0 ? "Ortiqcha to'langan" : 'Qolgan qarzimiz'} kind="TA'MINOTCHI"
            value={Math.abs(x.debt)} holder={x.name}
            lines={[['Olingan mahsulot', x.bought], ['Olingan pul', x.received], ["To'langan", x.bought + x.received - x.debt]]} />
        ))}
      </div>
    </>
  )
}

function CashForm({ direction, entry, onClose }: { direction: 'kirim' | 'chiqim'; entry?: CashEntry; onClose: () => void }) {
  const [suppliers] = useData<Supplier[]>([], 'suppliers.list')
  const [category, setCategory] = useState<CashCategory>((entry?.category || (entry ? 'boshqa' : CHOICES[direction][0])) as CashCategory)
  const [supplier, setSupplier] = useState(entry?.supplier_id ?? 0)
  const [amount, setAmount] = useState(entry ? String(entry.amount) : '')
  const [method, setMethod] = useState<PayMethod>(entry?.method ?? 'naqd')
  const [debts] = useData<Debt[]>([], 'debts.list')
  const [loans] = useData<Loan[]>([], 'loans.list')
  const [people] = useData<Debtor[]>([], 'debtors.list')
  const [debtor, setDebtor] = useState(!entry?.ref ? '' : entry.ref === 'newloan' ? 'new' : `${entry.ref}:${entry.ref_id}`)
  const [debtorName, setDebtorName] = useState(entry?.ref === 'newloan' ? entry.party : '')
  // Tahrirlashda shu yozuvning summasi qarzga qaytarib hisoblanadi
  const left = (key: string, remaining: number) => remaining + (entry && key === `${entry.ref}:${entry.ref_id}` ? entry.amount : 0)
  const debtors = [
    ...people.map((p) => ({ key: `person:${p.id}`, name: `${p.first_name} ${p.last_name}`.trim(), left: left(`person:${p.id}`, direction === 'kirim' ? p.goods_given : p.goods_taken) })),
    ...(direction === 'kirim' ? debts.map((d) => ({ key: `debt:${d.id}`, name: `${d.first_name} ${d.last_name}`.trim(), left: left(`debt:${d.id}`, d.remaining) })) : []),
    ...loans.filter((l) => l.direction === (direction === 'kirim' ? 'berdik' : 'oldik'))
      .map((l) => ({ key: `loan:${l.id}`, name: l.name, left: left(`loan:${l.id}`, l.remaining) }))
  ].filter((d) => d.left > 0)
  const nowValue = () => `${isoDate()}T${new Date().toTimeString().slice(0, 5)}`
  const [at, setAt] = useState(() => entry ? entry.created_at.slice(0, 16).replace(' ', 'T') : nowValue())
  const [note, setNote] = useState(entry?.note ?? '')
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const input = { direction, amount: money(amount), method, note, category, supplier_id: supplier || null, at, debtor, debtor_name: debtorName }
    if (await act(() => entry ? api('cash.update', entry.id, input) : api('cash.add', input), 'Saqlandi')) onClose()
  }
  const title = direction === 'kirim' ? 'Pul kirimi' : 'Pul chiqimi'
  return (
    <Modal title={entry ? `${title}ni tahrirlash` : title} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Turi">
            <select value={category} onChange={(e) => setCategory(e.target.value as CashCategory)}>
              {CHOICES[direction].map((c) => <option key={c} value={c}>{CATEGORY[c]}</option>)}
            </select>
          </Field>
          {category === 'qarzdor' && (
            <Field label={direction === 'kirim' ? 'Kimdan' : 'Kimga'}>
              <select value={debtor} onChange={(e) => setDebtor(e.target.value)} required>
                <option value="" disabled>Tanlang</option>
                {debtors.map((d) => <option key={d.key} value={d.key}>{d.name} — qarz {fmtMoney(d.left)}</option>)}
                <option value="new">{direction === 'kirim' ? '+ Yangi qarz olish' : '+ Yangi qarz berish'}</option>
              </select>
            </Field>
          )}
          {category === 'qarzdor' && debtor === 'new' && (
            <Field label="Ismi"><Input value={debtorName} onValue={setDebtorName} required /></Field>
          )}
          {category === 'taminotchi' && (
            <Field label="Qaysi ta'minotchi">
              <select value={supplier || ''} onChange={(e) => setSupplier(Number(e.target.value))} required>
                <option value="" disabled>{suppliers.length ? 'Tanlang' : "Avval ta'minotchi qo'shing"}</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Summa (so'm)"><Num value={amount} onValue={setAmount} required autoFocus /></Field>
          <Field label="Hisob">
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}><option value="naqd">Naqd pul</option><option value="karta">Bank kartasi</option></select>
          </Field>
          <Field label="Sana va soat">
            <input type="datetime-local" value={at} max={nowValue()} onChange={(e) => setAt(e.target.value)} required />
          </Field>
        </div>
        <Field label={category === 'boshqa' ? 'Izoh (nima uchun)' : 'Izoh'}><Input value={note} onValue={setNote} required={category === 'boshqa'} /></Field>
        <div className="actions"><button type="button" onClick={onClose}>Bekor</button><button className="primary" disabled={busy}>Saqlash</button></div>
      </form>
    </Modal>
  )
}
