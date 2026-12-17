import type { Sale, Settings } from '../shared/types'
import { fmtMoney, fmtNum, fmtSold } from '../shared/units'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const PAYMENT = { naqd: 'Naqd', karta: 'Karta', nasiya: 'Nasiya', aralash: 'Aralash' }

export function receiptHtml(sale: Sale, s: Settings): string {
  // Chop etiladigan eni: 58 mm qog'ozda 48 mm, 80 mm qog'ozda 72 mm
  const width = s.paper_width === '58' ? 48 : 72
  const row = (a: string, b: string, cls = '') => `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`
  const items = sale.items.map((i) => `<div>${esc(i.name)}</div>${row(
    `${fmtSold(i.qty, i.sale_type)} × ${fmtNum(i.price)}${i.sale_type === 'vazn' ? '/kg' : ''}`, fmtNum(i.total))}`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { margin: 0 } * { margin: 0; padding: 0; box-sizing: border-box }
    body { width: ${width}mm; margin: 0 auto; padding: 2mm 0 6mm; font: ${s.paper_width === '58' ? 11 : 12}px/1.35 "Consolas", monospace; color: #000; background: #fff }
    h1 { font-size: 15px; text-align: center } .c { text-align: center } hr { border: 0; border-top: 1px dashed #000; margin: 4px 0 }
    .row { display: flex; justify-content: space-between; gap: 6px } .row span:last-child { text-align: right; white-space: nowrap }
    .big { font-size: 15px; font-weight: bold }
  </style></head><body>
    <h1>${esc(s.shop_name)}</h1>
    <div class="c">Chek №${sale.id}</div><div class="c">${sale.created_at}</div>
    <div>Kassir: ${esc(sale.user_name ?? '')}</div>
    ${sale.kind !== 'zal' ? `<div class="big">Yetkazish</div>${sale.phone ? `<div>Tel: ${esc(sale.phone)}</div>` : ''}${sale.address ? `<div>${esc(sale.address)}</div>` : ''}` : ''}<hr>
    ${items}<hr>
    ${sale.delivery_fee ? row('Yetkazish', fmtMoney(sale.delivery_fee)) : ''}
    ${sale.discount ? row('Chegirma', '−' + fmtMoney(sale.discount)) : ''}
    ${row('JAMI', fmtMoney(sale.total), 'big')}
    ${row("To'lov", PAYMENT[sale.payment])}
    ${sale.payment === 'aralash' ? row('Naqd', fmtMoney(sale.paid - sale.card_amount)) + row('Karta', fmtMoney(sale.card_amount)) : ''}
    ${sale.payment === 'nasiya' ? row("To'landi", fmtMoney(sale.paid)) + row('Qarz', fmtMoney(sale.total - sale.paid))
      + `<div>${esc(sale.customer ?? '')}, muddat: ${sale.due_date}</div>` : ''}
    ${sale.cancelled_at ? '<hr><div class="c big">BEKOR QILINGAN</div>' : ''}
    <hr><div class="c">${esc(s.shop_info)}</div>
  </body></html>`
}
