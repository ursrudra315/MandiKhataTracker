import { createRoot } from 'react-dom/client'
import { LedgerRegister } from '../src/app/(frontend)/MandiApp'
import { useDeviceLedger } from './useDeviceLedger'
import './styles.css'

function App() {
  return <LedgerRegister backup={useDeviceLedger()} />
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<App />)
