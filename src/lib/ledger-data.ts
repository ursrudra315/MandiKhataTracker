export type Party = 'Kissan' | 'Vyapari'
export type Mode = 'Cash' | 'UPI' | 'Bank'
export type Direction = 'purchase' | 'sale'
export type Payment = { id: string; date: string; amount: number; mode: Mode; initial?: boolean }
export type Entry = {
  id: string; party: Party; date: string; name: string; village: string
  direction?: Direction; goods?: string
  quantity: string; gross: string; net: string; rate: string; labor: string; bardana: string
  commission: string; unit: '%' | '₹'; chargesPerKatta?: boolean; payments: Payment[]
}
export type CloudAccount = { id: string; email: string }
export type LedgerSnapshot = { revision: number; changeId: string | null; entries: Entry[] }

export const emptySnapshot = (): LedgerSnapshot => ({ revision: 0, changeId: null, entries: [] })
const sampleIds = new Set(['demo-1', 'demo-2', 'demo-3', 'demo-4', 'demo-5'])
export const withoutSamples = (entries: Entry[]) => entries.filter(entry => !sampleIds.has(entry.id))
export const maxBackupFileBytes = 12 * 1024 * 1024
export const maxLedgerEntries = 2500
export const isChangeId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= 240
const decimal = (value: unknown): value is string => typeof value === 'string' && value.length <= 32 &&
  (value === '' || (/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number(value) <= 1e12))
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9-]{1,64}$/i.test(value)
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

export function parseEntries(input: unknown): Entry[] | null {
  if (!Array.isArray(input) || input.length > maxLedgerEntries) return null
  const entries: Entry[] = []
  const ids = new Set<string>()
  for (const inputEntry of input) {
    const e = object(inputEntry)
    if (!e || !id(e.id) || ids.has(e.id) || !isDate(e.date) || !isText(e.name) || !e.name.trim() ||
      !isText(e.village) || !e.village.trim() || (e.goods !== undefined && !isText(e.goods)) ||
      (e.party !== 'Kissan' && e.party !== 'Vyapari') || (e.unit !== '%' && e.unit !== '₹') ||
      (e.direction !== undefined && e.direction !== 'purchase' && e.direction !== 'sale') ||
      (e.direction === 'sale' && (e.party !== 'Vyapari' || !e.goods?.trim())) ||
      (e.chargesPerKatta !== undefined && typeof e.chargesPerKatta !== 'boolean') ||
      !decimal(e.quantity) || !decimal(e.gross) || !decimal(e.net) || !decimal(e.rate) ||
      !decimal(e.labor) || !decimal(e.bardana) || !decimal(e.commission) ||
      !Array.isArray(e.payments) || e.payments.length > 500) return null
    const payments: Payment[] = []
    const paymentIds = new Set<string>()
    let initialCount = 0
    for (const inputPayment of e.payments) {
      const p = object(inputPayment)
      if (!p || !id(p.id) || paymentIds.has(p.id) || !isDate(p.date) ||
        typeof p.amount !== 'number' || !Number.isFinite(p.amount) || p.amount <= 0 || p.amount > 1e14 ||
        (p.mode !== 'Cash' && p.mode !== 'UPI' && p.mode !== 'Bank') ||
        (p.initial !== undefined && typeof p.initial !== 'boolean') || (p.initial && ++initialCount > 1)) return null
      paymentIds.add(p.id)
      payments.push({ id: p.id, date: p.date, amount: p.amount, mode: p.mode, ...(p.initial === undefined ? {} : { initial: p.initial }) })
    }
    ids.add(e.id)
    entries.push({
      id: e.id, date: e.date, name: e.name, village: e.village, party: e.party, quantity: e.quantity,
      gross: e.gross, net: e.net, rate: e.rate, labor: e.labor, bardana: e.bardana, commission: e.commission, unit: e.unit, payments,
      ...(e.direction === undefined ? {} : { direction: e.direction }), ...(e.goods === undefined ? {} : { goods: e.goods }),
      ...(e.chargesPerKatta === undefined ? {} : { chargesPerKatta: e.chargesPerKatta }),
    })
  }
  return entries
}

export function parseBackupFile(text: string): Entry[] | null {
  try {
    const file = object(JSON.parse(text.replace(/^\uFEFF/, '')))
    if (file?.version !== 1) return null
    const entries = parseEntries(file.entries)
    return entries && withoutSamples(entries)
  } catch {
    return null
  }
}

export function planBackupRestore(current: Entry[], backup: Entry[]) {
  const seen = new Set(current.map(entry => entry.id))
  const incoming = backup.filter(entry => {
    if (seen.has(entry.id)) return false
    seen.add(entry.id)
    return true
  })
  return { incoming, skipped: backup.length - incoming.length }
}
