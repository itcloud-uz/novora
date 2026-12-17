import { useState, type FormEvent } from 'react'
import type { Batch, Ingredient, PrepType, Product, SaleType } from '../../../shared/types'
import { factor, fmtMoney, fmtQty, fmtSold, INPUT_UNITS, toBase, type InputUnit } from '../../../shared/units'
import { ProductPic } from '../menuPhotos'
import { api, Field, Input, Modal, money, Num, num, Table, Tabs, useAction, useData, useUi } from '../ui'

const PREP: Record<PrepType, string> = { oldindan: 'Oldindan pishiriladi', buyurtmada: 'Buyurtma paytida tayyorlanadi' }
const SUGGESTED = ['san-sebastyan', 'kruassan', 'pirojniy', 'napoleon', 'chizkeyk', 'medovik', 'kofe']
const OTHER = 'Boshqa'

/** Rasmni kvadrat 128 px JPEG ga kichraytiradi (bazada ~5-10 KB) */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 128, 128)
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 128, 128)
  return c.toDataURL('image/jpeg', 0.82)
}

export function Products() {
  const [tab, setTab] = useState<'list' | 'journal'>('list')
  const [products] = useData<Product[]>([], 'products.list')
  const [showPics, reloadPics] = useData(true, 'pos.showPics')
  const [editing, setEditing] = useState<{ product?: Product } | null>(null)
  const [baking, setBaking] = useState<Product | null>(null)
  const { act } = useAction()
  const { confirm } = useUi()

  return (
    <section>
      <header className="page">
        <h1>Maxsulotlar</h1>
        <Tabs value={tab} onChange={setTab} tabs={[['list', 'Maxsulotlar'], ['journal', 'Pishirilganlar jurnali']]} />
        <button className={showPics ? 'on' : ''} aria-pressed={showPics} title="Kassada mahsulot rasmini ko'rsatish"
          onClick={() => api('products.showPics', !showPics).then(reloadPics)}>Rasm: {showPics ? 'yoqilgan' : "o'chirilgan"}</button>
        <button className="primary" onClick={() => setEditing({})}>+ Maxsulot qo'shish</button>
      </header>
      {tab === 'journal' ? <Journal /> : (
        <div className="cards">
          {!products.length && <p className="muted">Hozircha mahsulot yo'q. Avval Omborga xomashyo kiriting, keyin mahsulot va retsept qo'shing.</p>}
          {products.map((p) => (
            <article key={p.id} className="card">
              <h3>{p.name}</h3>
              <small className="muted">{PREP[p.prep_type]} · {p.sale_type === 'vazn' ? "vazn bo'yicha" : 'donalab'}</small>
              <dl>
                <dt>Sotuv narxi</dt><dd>{fmtMoney(p.price)}{p.sale_type === 'vazn' && ' / kg'}</dd>
                <dt>Tannarx</dt><dd>{fmtMoney(p.unit_cost)}</dd>
                <dt>Foyda</dt><dd className={p.profit < 0 ? 'neg' : 'pos'}>{fmtMoney(p.profit)}</dd>
                {p.prep_type === 'oldindan' && <><dt>Tayyor qoldiq</dt><dd><b>{fmtSold(p.stock, p.sale_type)}</b></dd></>}
              </dl>
              <p className="recipe muted">
                {fmtSold(p.recipe_yield, p.sale_type)} uchun: {p.items.map((i) => `${i.name} ${fmtQty(i.qty, i.unit!)}`).join(', ')}
              </p>
              <div className="row-actions">
                {p.prep_type === 'oldindan' && <button className="primary" onClick={() => setBaking(p)}>Pishirildi</button>}
                <button onClick={() => setEditing({ product: p })}>Tahrirlash</button>
                <button onClick={async () => (await confirm(`"${p.name}" o'chirilsinmi?`)) && act(() => api('products.archive', p.id), "O'chirildi")}>O'chirish</button>
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && <ProductForm product={editing.product} onClose={() => setEditing(null)} />}
      {baking && <BakeForm product={baking} onClose={() => setBaking(null)} />}
    </section>
  )
}

interface Row { id: number; qty: string; unit: InputUnit }

function ProductForm({ product, onClose }: { product?: Product; onClose: () => void }) {
  const [ingredients] = useData<Ingredient[]>([], 'stock.list')
  const [name, setName] = useState(product?.name ?? '')
  // Ro'yxatda yo'q nom "Boshqa" orqali qo'lda yoziladi
  const [custom, setCustom] = useState(!!product && !SUGGESTED.includes(product.name))
  const [price, setPrice] = useState(product ? String(product.price) : '')
  const [saleType, setSaleType] = useState<SaleType>(product?.sale_type ?? 'dona')
  const [prep, setPrep] = useState<PrepType>(product?.prep_type ?? 'oldindan')
  const [yieldQty, setYield] = useState(product ? String(product.recipe_yield) : '1')
  const [shelf, setShelf] = useState(product?.shelf_days ? String(product.shelf_days) : '')
  const [image, setImage] = useState<string | null>(product?.image ?? null)
  const [rows, setRows] = useState<Row[]>(product?.items.map((i) => ({ id: i.ingredient_id, qty: String(i.qty), unit: i.unit! })) ?? [])
  const { act, busy } = useAction()

  const change = (index: number, patch: Partial<Row>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  const free = ingredients.filter((i) => !rows.some((r) => r.id === i.id))
  const cost = rows.reduce((sum, r) => {
    const i = ingredients.find((x) => x.id === r.id)
    return sum + (i && i.qty > 0 ? (i.stock_value / i.qty) * toBase(num(r.qty) || 0, r.unit) : 0)
  }, 0)
  const unitCost = Math.round((cost / (num(yieldQty) || 1)) * (saleType === 'vazn' ? 1000 : 1))

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api('products.save', {
      id: product?.id, name, price: money(price), sale_type: saleType, prep_type: prep,
      recipe_yield: Math.round(num(yieldQty)),
      shelf_days: prep === 'oldindan' ? Math.round(num(shelf || '0')) : 0, image,
      items: rows.map((r) => ({ ingredient_id: r.id, qty: toBase(num(r.qty), r.unit) }))
    }), 'Mahsulot saqlandi')
    if (ok) onClose()
  }

  return (
    <Modal title={product ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Nomi">
            {custom ? (
              <div className="swap">
                <Input value={name} onValue={setName} placeholder="Mahsulot nomini yozing" autoFocus required />
                <button type="button" aria-label="Ro'yxatdan tanlash" title="Ro'yxatdan tanlash"
                  onClick={() => { setCustom(false); setName('') }}>▾</button>
              </div>
            ) : (
              <select value={name} autoFocus required onChange={(e) => {
                const other = e.target.value === OTHER
                setCustom(other)
                setName(other ? '' : e.target.value)
              }}>
                <option value="" disabled>Tanlang...</option>
                {SUGGESTED.map((s) => <option key={s}>{s}</option>)}
                <option>{OTHER}</option>
              </select>
            )}
          </Field>
          <Field label={saleType === 'vazn' ? "Sotuv narxi, 1 kg uchun (so'm)" : "Sotuv narxi, 1 dona (so'm)"}><Num value={price} onValue={setPrice} required /></Field>
          <Field label="Sotuv turi">
            <select value={saleType} onChange={(e) => { const t = e.target.value as SaleType; setSaleType(t); setYield(t === 'vazn' ? '1000' : '1') }}>
              <option value="dona">Donalab</option><option value="vazn">Vazn bo'yicha</option>
            </select>
          </Field>
          <Field label="Tayyorlanish turi">
            <select value={prep} onChange={(e) => setPrep(e.target.value as PrepType)}>
              <option value="oldindan">{PREP.oldindan}</option><option value="buyurtmada">{PREP.buyurtmada}</option>
            </select>
          </Field>
          <Field label={saleType === 'vazn' ? 'Retseptdan chiqadi (gramm)' : 'Retseptdan chiqadi (dona)'}><Num value={yieldQty} onValue={setYield} required /></Field>
          {prep === 'oldindan' && <Field label="Yaroqlilik muddati (kun), bo'sh bo'lsa cheklanmagan"><Num value={shelf} onValue={setShelf} /></Field>}
        </div>

        <Field label="Rasm (nomiga qarab avtomatik, xohlasangiz o‘z rasmingiz)">
          <div className="pic-field">
            <ProductPic name={name} image={image} />
            <label>
              {image ? 'Almashtirish' : 'O‘z rasmim'}
              <input type="file" accept="image/*" hidden onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) try { setImage(await shrink(f)) } catch { alert("Rasmni o'qib bo'lmadi") }
              }} />
            </label>
            {image && <button type="button" onClick={() => setImage(null)}>Olib tashlash</button>}
          </div>
        </Field>

        <h3>Retsept</h3>
        {!ingredients.length && <p className="muted">Omborda xomashyo yo'q. Avval Ombor bo'limida kiriting.</p>}
        {rows.map((r, index) => {
          const ing = ingredients.find((i) => i.id === r.id)
          return (
            <div className="recipe-row" key={r.id}>
              <select aria-label="Xomashyo" value={r.id} onChange={(e) => {
                const next = ingredients.find((i) => i.id === Number(e.target.value))!
                change(index, { id: next.id, unit: next.unit })
              }}>
                {ingredients.filter((i) => i.id === r.id || free.includes(i)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <Num aria-label="Miqdor" value={r.qty} onValue={(qty) => change(index, { qty })} placeholder="miqdor" required />
              <select aria-label="Birlik" value={r.unit} onChange={(e) => change(index, { unit: e.target.value as InputUnit })}>
                {INPUT_UNITS[ing?.unit ?? 'g'].map((u) => <option key={u}>{u}</option>)}
              </select>
              <span className="muted">{ing && ing.qty > 0 && num(r.qty) ? fmtMoney((ing.stock_value / ing.qty) * num(r.qty) * factor(r.unit)) : ''}</span>
              <button type="button" className="icon" aria-label="Olib tashlash" onClick={() => setRows(rows.filter((_, i) => i !== index))}>✕</button>
            </div>
          )
        })}
        <button type="button" disabled={!free.length}
          onClick={() => setRows([...rows, { id: free[0].id, qty: '', unit: free[0].unit }])}>+ Xomashyo qo'shish</button>
        <p className="total">
          Tannarx: {fmtMoney(unitCost)} · Foyda: {fmtMoney(money(price) - unitCost)} {saleType === 'vazn' ? '(1 kg)' : '(1 dona)'}
        </p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>
    </Modal>
  )
}

/** Pishirildi oynasi. action: admin saytida 'products.bake', oshxona panelida 'kitchen.bake'. */
export function BakeForm({ product, action = 'products.bake', onClose }: {
  product: { id: number; name: string; sale_type: SaleType }; action?: string; onClose: () => void
}) {
  const weight = product.sale_type === 'vazn'
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState<InputUnit>(weight ? 'kg' : 'dona')
  const { act, busy } = useAction()
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await act(() => api(action, product.id, toBase(num(qty), unit)), `${product.name}: qoldiqqa qo'shildi`)
    if (ok) onClose()
  }
  return (
    <Modal title={`Pishirildi: ${product.name}`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label={weight ? 'Necha kg / g pishirildi' : 'Necha dona pishirildi'}><Num value={qty} onValue={setQty} autoFocus required /></Field>
          {weight && (
            <Field label="Birlik">
              <select value={unit} onChange={(e) => setUnit(e.target.value as InputUnit)}><option>kg</option><option>g</option></select>
            </Field>
          )}
        </div>
        <p className="muted">Xomashyo retsept bo'yicha ombordan ayiriladi.</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Bekor</button>
          <button className="primary" disabled={busy}>Saqlash</button>
        </div>
      </form>
    </Modal>
  )
}

function Journal() {
  const [rows] = useData<Batch[]>([], 'batches.list')
  const { act } = useAction()
  const { confirm } = useUi()
  return (
    <Table head={['Sana va vaqt', 'Mahsulot', 'Miqdor', 'Qolgan', 'Yaroqli', 'Tannarx', 'Kim', '']}>
      {rows.map((b) => (
        <tr key={b.id} className={b.cancelled_at ? 'cancelled' : ''}>
          <td>{b.created_at}</td><td>{b.product_name}</td>
          <td>{fmtSold(b.qty, b.sale_type)}</td><td>{fmtSold(b.remaining_qty, b.sale_type)}</td>
          <td>{b.expires ? `${b.expires} gacha` : '—'}</td>
          <td>{fmtMoney(b.total_cost)}</td><td>{b.user_name}</td>
          <td>
            {b.cancelled_at ? <span className="badge">bekor qilingan</span> : b.remaining_qty === b.qty && (
              <button onClick={async () => (await confirm(`${b.product_name}: ${fmtSold(b.qty, b.sale_type)} pishirish bekor qilinsinmi? Xomashyo omborga qaytadi.`))
                && act(() => api('batches.cancel', b.id), 'Bekor qilindi')}>Bekor qilish</button>
            )}
          </td>
        </tr>
      ))}
    </Table>
  )
}
