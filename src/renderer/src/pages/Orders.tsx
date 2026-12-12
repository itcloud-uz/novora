import type { User } from '../../../shared/types'
import { Orders } from './Finance'

/** Kassa oynasida xodim zakaz qabul qiladi. */
export function OrdersPage({ user }: { user: User }) {
  return (
    <section>
      <header className="page"><h1>Zakazlar</h1></header>
      <Orders admin={user.role === 'admin'} />
    </section>
  )
}
