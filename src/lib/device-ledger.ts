import type { Entry } from './ledger-data'

export type DeviceLedger = {
  entries: Entry[]
  phase: 'checking' | 'local'
  storageError: string
  recoveryAvailable: boolean
  setEntries: (update: (previous: Entry[]) => Entry[]) => Promise<boolean>
  restore: (incoming: Entry[], reviewed: Entry[]) => Promise<{ added: number; skipped: number; error?: string }>
  download: () => void
}

// Device data may predate the cloud validator's numeric limits. This check
// prevents unsafe reads without normalizing or rounding historical values.
export function isEntryList(value: unknown): value is Entry[] {
  return Array.isArray(value) && value.every(entry => entry &&
    ['id', 'date', 'name', 'village', 'quantity', 'gross', 'net', 'rate', 'labor', 'bardana', 'commission']
      .every(key => typeof entry[key] === 'string') &&
    (entry.goods === undefined || typeof entry.goods === 'string') &&
    (entry.party === 'Kissan' || entry.party === 'Vyapari') &&
    (entry.unit === '%' || entry.unit === '₹') &&
    Array.isArray(entry.payments) && entry.payments.every((payment: unknown) =>
      !!payment && typeof payment === 'object' && 'id' in payment && typeof payment.id === 'string' &&
      'date' in payment && typeof payment.date === 'string' && 'amount' in payment && typeof payment.amount === 'number' &&
      Number.isFinite(payment.amount) && 'mode' in payment && typeof payment.mode === 'string'))
}
