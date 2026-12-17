import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Kitchen } from './pages/Kitchen'
import { UiProvider } from './ui'
import './styles.css'

createRoot(document.getElementById('root')!).render(<UiProvider>{location.pathname.startsWith('/oshxona') ? <Kitchen /> : <App />}</UiProvider>)
