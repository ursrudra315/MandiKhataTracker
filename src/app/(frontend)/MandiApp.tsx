'use client'

import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { maxBackupFileBytes, parseBackupFile, planBackupRestore, type Direction, type Entry, type Mode, type Party, type Payment } from '@/lib/ledger-data'
import { useLedgerBackup } from './useLedgerBackup'
import type { DeviceLedger } from '@/lib/device-ledger'

type Status = 'Pending' | 'Partial' | 'Paid'
type Tab = 'Ledger' | 'Sales' | 'Debit / Credit' | 'New Entry' | 'Khata' | 'Summary'
type WeightUnit = 'quintal' | 'kg'
type Draft = Omit<Entry, 'id' | 'payments'> & { status: Status; paid: string; mode: Mode }
type DocumentRow = [label: string, value: string]
type KhataDocument = { title: string; subtitle: string; sections: { title: string; rows: DocumentRow[] }[] }

const paths = {
  wheat: 'M5 20 19 6M8 17C3 17 3 13 3 11c4 0 6 2 5 6ZM11 14c-5 0-5-4-5-6 4 0 6 2 5 6ZM14 11c-5 0-5-4-5-6 4 0 6 2 5 6ZM17 8c-2-4 0-6 4-7 1 4-1 7-4 7ZM8 17c0 5 4 5 6 5 0-4-2-6-6-5ZM11 14c0 5 4 5 6 5 0-4-2-6-6-5ZM14 11c0 5 4 5 6 5 0-4-2-6-6-5Z',
  ledger: 'M4 19V5a2 2 0 0 1 2-2h13v18H6a2 2 0 1 1 0-4h13M9 7h6m-6 4h5',
  wallet: 'M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6m19 6h-5a2 2 0 0 0 0 4h5',
  chart: 'M4 4v16h16M9 15v-4m5 4V7m5 8v-6',
  plus: 'M12 5v14M5 12h14',
  search: 'M21 21l-4.4-4.4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  calendar: 'M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  pin: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  down: 'm6 9 6 6 6-6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  briefcase: 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12a20 20 0 0 0 18 0M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  chat: 'M21 11a9 9 0 0 1-9 9 9 9 0 0 1-4-.9L3 21l1.9-5A9 9 0 1 1 21 11Zm-13-1h8m-8 4h5',
  print: 'M6 8V3h12v5M6 17H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6zm12-3h1',
  moon: 'M20.9 13.35A9 9 0 1 1 10.65 3.1 7 7 0 0 0 20.9 13.35Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19m12-7a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  cloud: 'M7 18a5 5 0 1 1 .9-9.9 6 6 0 0 1 11.5 2.4A3.8 3.8 0 0 1 19 18H7Z',
  close: 'm6 6 12 12M18 6 6 18',
} as const

function Icon({ name, size = 20, className = '' }: { name: keyof typeof paths; size?: number; className?: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d={paths[name]} /></svg>
}

function GrainArt() {
  return <svg aria-hidden="true" viewBox="0 0 235 185" fill="none" className="pointer-events-none absolute -right-3 bottom-0 h-full w-[48%] max-w-60">
    <g stroke="#a4b681" opacity=".23"><circle cx="157" cy="97" r="83" /><circle cx="157" cy="97" r="68" /><circle cx="157" cy="97" r="53" /><path d="M157 10v173M71 97h164" strokeDasharray="2 6" /></g>
    <g stroke="#b2c48c" strokeWidth="1.3" opacity=".88" strokeLinecap="round" strokeLinejoin="round">
      <path d="M115 182c15-32 32-65 59-123m-44 123c13-24 35-44 65-65m-64 65c1-23-6-48-17-68" />
      <path d="M174 59c-4-15 4-23 13-28 2 13-2 24-13 28Zm-6 14c-12-5-15-16-12-28 9 6 14 14 12 28Zm-7 15c-12-5-15-16-12-28 9 6 14 14 12 28Zm-7 15c-12-5-15-16-12-28 9 6 14 14 12 28Zm-7 15c-12-5-15-16-12-28 9 6 14 14 12 28Zm21-45c12 2 21-4 25-15-11-1-21 4-25 15Zm-7 15c12 2 21-4 25-15-11-1-21 4-25 15Zm-7 15c12 2 21-4 25-15-11-1-21 4-25 15Zm-7 15c12 2 21-4 25-15-11-1-21 4-25 15Z" />
      <path d="M195 117c1-11 7-16 18-17-3 10-9 15-18 17Zm-14 10c-5-9-2-16 5-22 3 9 1 16-5 22Zm-12 10c-5-9-2-16 5-22 3 9 1 16-5 22Zm12-10c9 5 17 3 23-4-9-4-17-2-23 4Zm-12 10c9 5 17 3 23-4-9-4-17-2-23 4ZM114 114c-10-3-13-9-13-18 8 3 13 9 13 18Zm5 13c-10 0-16-5-19-13 9 0 16 5 19 13Zm5 14c-10 0-16-5-19-13 9 0 16 5 19 13Zm-5-14c7-5 8-12 4-20-6 5-8 12-4 20Zm5 14c7-5 8-12 4-20-6 5-8 12-4 20Z" />
      <path d="M116 54v10m-5-5h10m86 20v8m-4-4h8M92 100v8m-4-4h8" opacity=".75" />
    </g>
  </svg>
}

const dateKey = (offset = 0) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const displayDate = (date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', options)
const money = (amount: number) => `${amount < 0 ? '−' : ''}₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const kgPerQuintal = 100
const kgPerKatta = 2
const cleanWeight = (value: number) => Number(value.toFixed(9))
const quintals = (kg: number) => cleanWeight(kg / kgPerQuintal)
const weight = (kg: number, unit: WeightUnit = 'quintal') =>
  `${(unit === 'kg' ? kg : quintals(kg)).toLocaleString('en-IN', { maximumFractionDigits: unit === 'kg' ? 3 : 5 })} ${unit}`
const bothWeights = (kg: number) => `${weight(kg)} (${weight(kg, 'kg')})`
const n = (value: string) => Number(value) || 0
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const isSale = (entry: { direction?: Direction }) => entry.direction === 'sale'
const chargeSign = (entry: { direction?: Direction; party: Party }) => !isSale(entry) && entry.party === 'Kissan' ? -1 : 1
const settlementLabel = (entry: { direction?: Direction }) => isSale(entry) ? 'Amount received' : 'Amount paid'
const prices = (entry: Omit<Entry, 'payments' | 'id'>) => {
  const base = round(n(entry.net) * n(entry.rate))
  const commission = round(entry.unit === '%' ? base * n(entry.commission) / 100 : n(entry.commission))
  const labor = entry.chargesPerKatta ? round(n(entry.labor) * n(entry.quantity)) : n(entry.labor)
  const bardana = entry.chargesPerKatta ? round(n(entry.bardana) * n(entry.quantity)) : n(entry.bardana)
  const total = round(base + chargeSign(entry) * (commission + labor) + bardana)
  return { base, commission, labor, bardana, total }
}
const amounts = (entry: Entry) => {
  const price = prices(entry)
  const paid = round(entry.payments.reduce((sum, payment) => sum + payment.amount, 0))
  const due = round(price.total - paid)
  const status: Status = due <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending'
  return { ...price, paid, due, status }
}
const totals = (entries: Entry[]) => entries.reduce((sum, entry) => {
  const a = amounts(entry)
  return { purchases: round(sum.purchases + a.total), paid: round(sum.paid + a.paid), pending: round(sum.pending + a.due), net: sum.net + n(entry.net) }
}, { purchases: 0, paid: 0, pending: 0, net: 0 })
const modes: Mode[] = ['Cash', 'UPI', 'Bank']
const statuses: Status[] = ['Pending', 'Partial', 'Paid']
const parties: Party[] = ['Kissan', 'Vyapari']
const blank = (direction: Direction = 'purchase'): Draft => ({ direction, party: direction === 'sale' ? 'Vyapari' : 'Kissan', date: dateKey(), name: '', village: '', goods: '', quantity: '', gross: '', net: '', rate: '', labor: '', bardana: '', chargesPerKatta: true, commission: '', unit: '%', mode: 'Cash', status: 'Pending', paid: '' })
const themeKey = 'mandi-khata-theme'
function loadTheme(): boolean {
  try { return localStorage.getItem(themeKey) === 'dark' }
  catch { return false }
}
const card = 'rounded-[18px] border border-line bg-surface shadow-[0_2px_3px_#203e2405]'
const field = 'min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 text-base text-ink placeholder:text-muted'
const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-action px-4 py-2 font-bold text-white hover:bg-action-hover'
const secondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-bold text-forest hover:bg-mist'
const whatsapp = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`
const receipt = (entry: Entry): KhataDocument => {
  const a = amounts(entry)
  const sign = chargeSign(entry) < 0 ? '−' : '+'
  const chargeRate = (value: string) => entry.chargesPerKatta ? ` (${money(n(value))}/katta)` : ''
  const sale = isSale(entry)
  return {
    title: sale ? 'Sale receipt' : 'Purchase receipt',
    subtitle: `${sale ? 'S' : 'P'}-${entry.id.slice(0, 8).toUpperCase()} · ${displayDate(entry.date)}`,
    sections: [
      { title: sale ? 'Buyer details' : 'Supplier details', rows: [[sale ? 'Sold to' : 'Purchased from', entry.name], ['Village', entry.village], ['Calculation', sale ? 'Vyapari' : entry.party], ['Goods', entry.goods || 'Not specified']] },
      { title: 'Weight and charges', rows: [
        ['Quantity', `${entry.quantity || 0} katta`], ['Gross weight', bothWeights(n(entry.gross))], ['Net weight', bothWeights(n(entry.net))], ['Rate', `${money(n(entry.rate))}/kg`],
        ['Base amount', money(a.base)], [entry.unit === '%' ? `Commission (${n(entry.commission)}%)` : 'Commission', `${sign}${money(a.commission)}`],
        ['Labor', `${sign}${money(a.labor)}${chargeRate(entry.labor)}`], ['Bardana', `+${money(a.bardana)}${chargeRate(entry.bardana)}`],
      ] },
      { title: 'Settlement', rows: [['Final total', money(a.total)], [settlementLabel(entry), money(a.paid)], [sale ? 'Due from buyer' : 'Due to supplier', money(a.due)], ['Status', a.status]] },
      { title: 'Payment history', rows: entry.payments.length ? entry.payments.map(p => [`${displayDate(p.date)} · ${p.mode}`, money(p.amount)]) : [['Payments', 'None recorded']] },
    ],
  }
}
const documentText = (doc: KhataDocument) => [
  `Mandi Khata · ${doc.title}`, doc.subtitle,
  ...doc.sections.map(section => `${section.title}\n${section.rows.map(([label, value]) => `${label}: ${value}`).join('\n')}`),
].join('\n\n')

function DocumentView({ doc }: { doc: KhataDocument }) {
  return <article className="space-y-4 rounded-2xl border border-line bg-surface p-4 text-ink print:rounded-none print:border-0 print:p-0">
    <header className="border-b border-line pb-3"><p className="text-sm font-extrabold text-forest">Mandi Khata</p><h2 className="font-display text-2xl font-extrabold tracking-tight">{doc.title}</h2><p className="mt-1 text-sm text-muted">{doc.subtitle}</p></header>
    {doc.sections.map(({ title, rows }, i) => <section key={i} className="print:break-inside-avoid">
      <h3 className="border-b border-line pb-1.5 text-sm font-extrabold text-forest">{title}</h3>
      <dl className="divide-y divide-line">{rows.map(([label, value], j) => <div key={j} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-2 py-1.5 text-sm"><dt className="wrap-break-word text-muted">{label}</dt><dd className="text-right font-semibold wrap-break-word tabular-nums">{value}</dd></div>)}</dl>
    </section>)}
  </article>
}

function DocumentActions({ doc }: { doc: KhataDocument }) {
  const [message, setMessage] = useState('')
  const text = documentText(doc)
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: `Mandi Khata · ${doc.title}`, text })
      else { await navigator.clipboard.writeText(text); setMessage('Document copied.') }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setMessage('Device sharing is unavailable. Use WhatsApp or the print option.')
    }
  }
  return <div className="space-y-2"><div className="flex flex-wrap gap-2">
    <button type="button" className={primary} onClick={() => window.print()}><Icon name="print" size={17} /> Print / Save PDF</button>
    <a className={secondary} href={whatsapp(text)} target="_blank" rel="noreferrer"><Icon name="chat" size={17} /> WhatsApp</a>
    <button type="button" className={secondary} onClick={share}>{typeof navigator.share === 'function' ? 'Share' : 'Copy'}</button>
  </div>{message && <p role="status" className="text-sm text-muted">{message}</p>}</div>
}

function Badge({ value }: { value: Party | Status }) {
  const colors = { Kissan: 'bg-success-surface text-forest', Vyapari: 'bg-blue-surface text-blue-text', Pending: 'bg-danger-surface text-danger', Partial: 'bg-warning-surface text-warning-text', Paid: 'bg-success-surface text-forest' }
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${colors[value]}`}>{!parties.includes(value as Party) && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}{value}</span>
}

function SectionTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="mb-5">
    <p className="mb-1.5 flex items-center gap-2 text-xs font-extrabold tracking-[.16em] text-forest uppercase"><span aria-hidden="true" className="h-px w-4 bg-forest" />{eyebrow}</p>
    <h1 className="font-display text-[2.55rem] leading-[1.03] font-bold tracking-[-.06em]">{title}</h1>
    <p className="mt-2 text-sm text-muted">{description}</p>
  </div>
}

function Stat({ label, value, detail, className = '' }: { label: string; value: string; detail?: string; className?: string }) {
  return <div className="min-w-0"><dt className="text-sm leading-tight text-muted">{label}</dt><dd className={`mt-1 font-extrabold tracking-tight break-words tabular-nums ${className}`}>{value}{detail && <span className="block text-sm font-semibold text-muted">{detail}</span>}</dd></div>
}

function LedgerCard({ entry, expanded, toggle, edit, remove, payment, openReceipt }: { entry: Entry; expanded: boolean; toggle: () => void; edit: () => void; remove: () => void; payment: () => void; openReceipt: () => void }) {
  const a = amounts(entry)
  const sign = chargeSign(entry) < 0 ? '−' : '+'
  const sale = isSale(entry)
  return <article className={card}>
    <button type="button" onClick={toggle} aria-expanded={expanded} aria-controls={`details-${entry.id}`} className="block w-full rounded-[18px] p-3.5 text-left sm:p-4">
      <div className="flex items-start gap-2.5 sm:gap-3">
        <div className={`grid size-10 shrink-0 place-items-center rounded-xl ${entry.party === 'Kissan' ? 'bg-mist text-forest' : 'bg-blue-surface text-blue-text'}`}><Icon name={entry.party === 'Kissan' ? 'wheat' : 'briefcase'} size={19} /></div>
        <div className="min-w-0 flex-1"><h3 className="font-display text-lg leading-tight font-bold tracking-tight break-words">{entry.name}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-muted"><Icon name="pin" size={13} /> {entry.village} <span aria-hidden="true">·</span> <time dateTime={entry.date}>{displayDate(entry.date)}</time></p>
          {entry.goods && <p className="mt-0.5 text-sm wrap-break-word text-muted">{entry.goods}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 min-[410px]:flex-row"><Badge value={entry.party} /><Badge value={a.status} /></div>
      </div>
      <dl className="mt-3.5 grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-2 border-t border-line pt-3 sm:gap-3">
        <Stat label="Net weight" value={weight(n(entry.net))} detail={weight(n(entry.net), 'kg')} />
        <Stat label="Final total" value={money(a.total)} />
        <Stat label={sale ? 'Due from buyer' : 'Balance due'} value={money(a.due)} className={a.due > 0 ? 'text-danger' : 'text-forest'} />
        <span className="grid size-7 place-items-center self-center rounded-full bg-paper text-muted"><Icon name="down" size={16} className={expanded ? 'rotate-180' : ''} /></span>
      </dl>
    </button>
    <div id={`details-${entry.id}`} hidden={!expanded} className="space-y-4 border-t border-line px-4 py-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Quantity" value={`${entry.quantity || 0} katta`} /><Stat label="Gross weight" value={weight(n(entry.gross))} detail={weight(n(entry.gross), 'kg')} /><Stat label="Rate" value={`${money(n(entry.rate))}/kg`} />
        <Stat label="Base amount" value={money(a.base)} /><Stat label={`Commission${entry.unit === '%' ? ` (${n(entry.commission)}%)` : ''}`} value={`${sign}${money(a.commission)}`} />
        <Stat label="Labor" value={`${sign}${money(a.labor)}`} detail={entry.chargesPerKatta ? `${money(n(entry.labor))}/katta` : undefined} />
        <Stat label="Bardana" value={`+${money(a.bardana)}`} detail={entry.chargesPerKatta ? `${money(n(entry.bardana))}/katta` : undefined} />
        <Stat label={settlementLabel(entry)} value={money(a.paid)} />
      </dl>
      <div className="rounded-xl bg-paper p-3"><h4 className="text-sm font-bold">Payment history</h4>
        {entry.payments.length ? <ul className="mt-2 space-y-2">{entry.payments.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="text-muted">{displayDate(p.date)} · {p.mode}</span><strong>{money(p.amount)}</strong></li>)}</ul> : <p className="mt-1 text-sm text-muted">No payments recorded yet.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {a.due > 0 && <button type="button" className={`${primary} text-sm`} onClick={payment}><Icon name="plus" size={16} /> {sale ? 'Record Collection' : 'Record Payment'}</button>}
        <button type="button" className={secondary} onClick={openReceipt}><Icon name="ledger" size={16} /> View / Print Receipt</button>
        <a className={secondary} href={whatsapp(documentText(receipt(entry)))} target="_blank" rel="noreferrer"><Icon name="chat" size={16} /> Share on WhatsApp</a>
        <button type="button" className={secondary} onClick={edit}>Edit</button><button type="button" className={`${secondary} text-danger`} onClick={remove}>Delete</button>
      </div>
    </div>
  </article>
}

function Input({ label, value, onChange, type = 'text', numeric = false, required = false, placeholder }: { label: string; value: string; onChange: (value: string) => void; type?: string; numeric?: boolean; required?: boolean; placeholder?: string }) {
  return <label className="block min-w-0 text-sm font-bold">{label}<input className={`${field} mt-1.5 font-medium`} type={numeric ? 'number' : type} inputMode={numeric ? 'decimal' : undefined} min={numeric ? 0 : undefined} step={numeric ? 'any' : undefined} placeholder={placeholder ?? (numeric ? '0' : undefined)} value={value} required={required} onChange={e => onChange(e.target.value)} /></label>
}

function EntryForm({ draft, update, entries, editing, onSave, cancel }: { draft: Draft; update: (patch: Partial<Draft>) => void; entries: Entry[]; editing?: Entry; onSave: (payment: number, weights: Pick<Entry, 'gross' | 'net'>) => void; cancel: () => void }) {
  const [error, setError] = useState('')
  const [suggest, setSuggest] = useState(false)
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('quintal')
  const [grossInput, setGrossInput] = useState(() => draft.gross ? String(quintals(n(draft.gross))) : '')
  const grossKg = cleanWeight(n(grossInput) * (weightUnit === 'quintal' ? kgPerQuintal : 1))
  const deductionKg = cleanWeight(n(draft.quantity) * kgPerKatta)
  const calculatedNetKg = cleanWeight(grossKg - deductionKg)
  const keepRecordedNet = !!editing && grossKg === cleanWeight(n(editing.gross)) &&
    n(draft.quantity) === n(editing.quantity) && calculatedNetKg !== n(editing.net)
  const netKg = keepRecordedNet ? n(draft.net) : calculatedNetKg
  const weights = { gross: grossInput ? String(grossKg) : '', net: grossInput || keepRecordedNet ? String(netKg) : '' }
  const a = prices({ ...draft, ...weights })
  const sale = isSale(draft)
  const laterPaid = round(editing?.payments.filter(p => !p.initial).reduce((sum, p) => sum + p.amount, 0) ?? 0)
  const first = draft.status === 'Paid' ? Math.max(0, round(a.total - laterPaid)) : draft.status === 'Pending' ? 0 : round(n(draft.paid))
  const paid = round(first + laterPaid)
  const due = round(a.total - paid)
  const sign = chargeSign(draft) < 0 ? '−' : '+'
  const suggestions = [...new Map(entries.filter(e => isSale(e) === sale && e.name.toLowerCase().includes(draft.name.trim().toLowerCase())).map(e => [`${e.name.toLowerCase()}|${e.village.toLowerCase()}`, e])).values()].slice(0, 5)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft.name.trim() || !draft.village.trim()) return setError('Enter a name and village.')
    if (sale && !draft.goods?.trim()) return setError('Enter the goods sold.')
    if (!keepRecordedNet && netKg <= 0) return setError('Gross weight must be greater than the katta deduction.')
    if (n(draft.rate) <= 0) return setError('Rate must be greater than zero.')
    if (a.total < 0) return setError('Charges cannot make the final total negative.')
    if (due < 0) return setError(`${settlementLabel(draft)} cannot exceed the final total.`)
    if (draft.status === 'Pending' && paid > 0) return setError('This entry already has recorded payments. Select Partial or Paid.')
    if (draft.status === 'Partial' && (paid <= 0 || due <= 0)) return setError('Enter a partial payment greater than zero and less than the final total.')
    setError('')
    onSave(first, weights)
  }
  const numeric = (label: string, k: 'quantity' | 'rate' | 'labor' | 'bardana' | 'commission', required = false) => <Input key={k} label={label} value={draft[k]} onChange={value => update({ [k]: value })} numeric required={required} />
  return <>
    <SectionTitle eyebrow={sale ? 'Sales register' : 'Purchase register'} title={editing ? (sale ? 'Edit sale' : 'Edit purchase') : (sale ? 'New sale' : 'New purchase')} description={sale ? 'Record goods sold, the buyer, and payment received.' : 'Record a mandi purchase and its payment in one place.'} />
    <form onSubmit={submit} className="space-y-3">
      <section className={`${card} space-y-4 p-4`}>
        {!editing && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Transaction type">{(['purchase', 'sale'] as const).map(direction => <button type="button" key={direction} aria-pressed={isSale(draft) === (direction === 'sale')} onClick={() => { if ((direction === 'sale') !== sale) update({ direction, party: direction === 'sale' ? 'Vyapari' : 'Kissan' }) }} className={`min-h-11 rounded-xl border text-sm font-bold capitalize ${isSale(draft) === (direction === 'sale') ? 'border-forest bg-mist text-forest' : 'border-line text-muted'}`}>{direction}</button>)}</div>}
        {sale ? <p className="rounded-xl bg-blue-surface px-3 py-2.5 text-sm text-blue-text"><strong>Vyapari calculation:</strong> commission, labor, and bardana are added to the base.</p> : <div className="grid grid-cols-2 gap-2 rounded-2xl bg-paper p-1" aria-label="Party type" role="group">
          {parties.map(p => <button key={p} type="button" aria-pressed={draft.party === p} onClick={() => update({ party: p })} className={`flex min-h-12 items-center justify-center gap-2 rounded-xl font-bold ${draft.party === p ? p === 'Kissan' ? 'bg-action text-white' : 'bg-[#285082] text-white' : p === 'Kissan' ? 'text-forest' : 'text-blue-text'}`}><Icon name={p === 'Kissan' ? 'wheat' : 'briefcase'} size={18} />{p}</button>)}
        </div>}
        <Input label="Date" type="date" value={draft.date} onChange={date => update({ date })} required />
        <div className="grid grid-cols-2 gap-3">
          <div className="relative min-w-0" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSuggest(false) }}>
            <label className="block text-sm font-bold">{sale ? 'Buyer name' : 'Supplier name'}<input className={`${field} mt-1.5 font-medium`} value={draft.name} required autoComplete="off" placeholder={sale ? 'Sold to' : 'Purchased from'} onFocus={() => setSuggest(true)} onKeyDown={e => { if (e.key === 'Escape') setSuggest(false) }} onChange={e => { update({ name: e.target.value }); setSuggest(true) }} /></label>
            {suggest && draft.name.trim() && suggestions.length > 0 && <ul aria-label="Matching parties" className="absolute inset-x-0 top-full z-10 mt-1 rounded-xl border border-line bg-surface shadow-lg">{suggestions.map(e => <li key={e.id}><button type="button" className="min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-mist" onClick={() => { update({ name: e.name, village: e.village }); setSuggest(false) }}><strong>{e.name}</strong><span className="block text-muted">{e.village}</span></button></li>)}</ul>}
          </div>
          <Input label="Village" value={draft.village} onChange={village => update({ village })} required placeholder="Village name" />
        </div>
        <Input label={sale ? 'Goods sold' : 'Goods purchased (optional)'} value={draft.goods ?? ''} onChange={goods => update({ goods })} placeholder="e.g. Wheat" required={sale} />
      </section>
      <section className={`${card} p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">{sale ? 'Sale details' : 'Purchase details'}</h2>
          <div className="flex gap-1 rounded-xl bg-paper p-1" role="group" aria-label="Weight unit">
            {(['quintal', 'kg'] as const).map(unit => <button type="button" key={unit} aria-pressed={weightUnit === unit} onClick={() => {
              if (unit === weightUnit) return
              setGrossInput(grossInput ? String(unit === 'kg' ? grossKg : quintals(grossKg)) : '')
              setWeightUnit(unit)
            }} className={`min-h-11 min-w-11 rounded-lg px-2.5 text-sm font-bold ${weightUnit === unit ? 'bg-action text-white' : 'text-forest'}`}>{unit === 'quintal' ? 'Quintal' : 'kg'}</button>)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {numeric('Quantity (katta)', 'quantity', !keepRecordedNet)}
          <Input label={`Gross weight (${weightUnit})`} value={grossInput} onChange={setGrossInput} numeric required={!keepRecordedNet} />
          <div className="col-span-2 rounded-xl bg-mist px-3 py-2.5" aria-live="polite">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span className="text-sm font-bold">Net weight</span><span className="font-bold text-forest tabular-nums">{weights.net ? weight(netKg, weightUnit) : '—'}</span></div>
            <p className="mt-1 text-sm text-muted">{keepRecordedNet ? 'Previously saved net weight. Change quantity or gross weight to recalculate.' : <>Gross weight minus 2 kg per katta{deductionKg > 0 && ` · Deduction: ${weight(deductionKg, weightUnit)}`}</>}</p>
            {weights.net && <p className="mt-1 text-sm text-muted">Equivalent: {weight(netKg, weightUnit === 'quintal' ? 'kg' : 'quintal')}</p>}
          </div>
          <div className="col-span-2">{numeric('Rate (₹/kg)', 'rate', true)}</div>
          {numeric(draft.chargesPerKatta ? 'Labor (₹/katta)' : 'Labor total (₹)', 'labor')}
          {numeric(draft.chargesPerKatta ? 'Bardana (₹/katta)' : 'Bardana total (₹)', 'bardana')}
          <p className="col-span-2 text-sm text-muted">{draft.chargesPerKatta ? 'Each rate is multiplied by the number of katta.' : 'This older entry has no original katta quantity, so its charges are kept as flat totals.'}</p>
        </div>
      </section>
      <section className={`${card} space-y-3 p-4`}>
        <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">Variable commission</h2>
          <div className="flex gap-1 rounded-xl bg-paper p-1" role="group" aria-label="Commission unit">{(['%', '₹'] as const).map(unit => <button type="button" key={unit} aria-label={unit === '%' ? 'Percentage' : 'Rupees'} aria-pressed={draft.unit === unit} onClick={() => update({ unit, commission: draft.unit !== unit && draft.commission ? String(unit === '₹' ? a.commission : a.base ? round(a.commission / a.base * 100) : 0) : draft.commission })} className={`size-11 rounded-lg font-bold ${draft.unit === unit ? 'bg-action text-white' : 'text-forest'}`}>{unit}</button>)}</div>
        </div>
        <div className="grid grid-cols-4 gap-2">{['1', '1.5', '2', '2.5'].map(c => <button type="button" key={c} aria-pressed={draft.unit === '%' && draft.commission === c} className={`min-h-11 rounded-xl border px-1 text-sm font-bold ${draft.unit === '%' && draft.commission === c ? 'border-forest bg-mist text-forest' : 'border-line text-muted'}`} onClick={() => update({ unit: '%', commission: c })}>{c}%</button>)}</div>
        {numeric(`Custom commission (${draft.unit})`, 'commission')}
        <p className="text-sm text-muted" aria-live="polite">Commission amount <strong className="ml-1 text-ink">{money(a.commission)}</strong>{draft.unit === '%' && ' on the base amount'}</p>
      </section>
      <section className={`${card} space-y-3 p-4`}><h2 className="font-display text-lg font-bold">Payment</h2>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Payment status">{statuses.map(status => <button type="button" key={status} aria-pressed={draft.status === status} onClick={() => update({ status })} className={`min-h-11 rounded-xl border text-sm font-bold ${draft.status === status ? 'border-forest bg-mist text-forest' : 'border-line text-muted'}`}>{status}</button>)}</div>
        <label className="block text-sm font-bold">{laterPaid ? `Initial ${settlementLabel(draft).toLowerCase()}` : settlementLabel(draft)} (₹)<input className={`${field} mt-1.5 font-medium`} type="number" inputMode="decimal" step="any" min="0" required={draft.status === 'Partial' && !laterPaid} placeholder="0" readOnly={draft.status !== 'Partial'} value={draft.status === 'Partial' ? draft.paid : first} onChange={e => update({ paid: e.target.value })} /></label>
        {laterPaid > 0 && <p className="text-sm text-muted">Later payments of {money(laterPaid)} are included in the balance calculation below.</p>}
        <fieldset><legend className="mb-2 text-sm font-bold">Payment mode</legend><div className="grid grid-cols-3 gap-2">{modes.map(mode => <button type="button" key={mode} aria-pressed={draft.mode === mode} onClick={() => update({ mode })} className={`min-h-11 rounded-xl border text-sm font-bold ${draft.mode === mode ? 'border-forest bg-mist text-forest' : 'border-line text-muted'}`}>{mode}</button>)}</div></fieldset>
      </section>
      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 rounded-t-2xl border border-line bg-surface p-3 shadow-[0_-4px_22px_#213b2414]">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:grid-cols-4">{[['Base', money(a.base)], ['Commission', `${sign}${money(a.commission)}`], ['Labor', `${sign}${money(a.labor)}`], ['Bardana', `+${money(a.bardana)}`]].map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-x-1 sm:block"><dt className="text-muted">{label}</dt><dd className="font-bold">{value}</dd></div>)}</dl>
        <dl className="mt-2 grid grid-cols-2 gap-3 border-t border-line pt-2"><Stat label="Final total" value={money(a.total)} className="text-xl text-forest" /><Stat label={sale ? 'Due from buyer' : 'Balance due'} value={money(due)} className={`text-xl ${due > 0 ? 'text-danger' : ''}`} /></dl>
        {error && <p role="alert" className="mt-2 text-sm font-bold text-danger">{error}</p>}
        <button className={`${primary} mt-2 w-full`} type="submit">{sale ? 'Save Sale' : 'Save Purchase'} <Icon name="arrow" size={17} /></button>
        {editing && <button type="button" onClick={cancel} className="min-h-11 w-full text-sm font-bold text-muted">Cancel edit</button>}
      </div>
    </form>
  </>
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="modal-title" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }} className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-md rounded-[22px] border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-[#13271bbb] print:hidden">
    <div className="p-5"><div className="mb-3 flex items-center justify-between gap-2"><h2 id="modal-title" className="font-display text-2xl font-bold">{title}</h2><button type="button" aria-label="Close dialog" className="grid size-11 place-items-center rounded-full bg-paper" onClick={onClose}><Icon name="close" /></button></div>{children}</div>
  </dialog>
}

function PaymentForm({ entry, save }: { entry: Entry; save: (payment: Payment) => void }) {
  const [date, setDate] = useState(() => dateKey())
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<Mode>('Cash')
  const [error, setError] = useState('')
  const due = amounts(entry).due
  return <form className="space-y-3" onSubmit={e => {
    e.preventDefault()
    const value = round(n(amount))
    if (value <= 0 || value > due) return setError(`Enter a payment greater than ₹0 and no more than ${money(due)}.`)
    save({ id: crypto.randomUUID(), date, amount: value, mode })
  }}>
    <p className="text-sm text-muted">{entry.name} · {isSale(entry) ? 'Due from buyer' : 'Due to supplier'} <strong className="text-danger">{money(due)}</strong></p>
    <Input label="Payment date" value={date} onChange={setDate} type="date" required />
    <Input label="Amount (₹)" value={amount} onChange={setAmount} numeric required />
    <button type="button" className={secondary} onClick={() => { setAmount(String(due)); setError('') }}>Use full balance</button>
    <label className="block text-sm font-bold">Payment mode<select className={`${field} mt-1.5`} value={mode} onChange={e => setMode(e.target.value as Mode)}>{modes.map(m => <option key={m}>{m}</option>)}</select></label>
    {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}
    <button type="submit" className={`${primary} w-full`}>{isSale(entry) ? 'Save Payment Received' : 'Save Payment'}</button>
  </form>
}

function Empty({ text }: { text: string }) {
  return <div className={`${card} py-9 text-center text-sm text-muted`}><Icon name="ledger" className="mx-auto mb-2 text-forest" />{text}</div>
}

function groupedAccounts(entries: Entry[]) {
  const groups = new Map<string, Entry[]>()
  entries.forEach(e => {
    const id = JSON.stringify([e.name.trim().toLowerCase(), e.village.trim().toLowerCase()])
    groups.set(id, [...(groups.get(id) ?? []), e])
  })
  return [...groups.entries()].map(([id, group]) => ({ id, group, ...totals(group) })).sort((a, b) => b.pending - a.pending)
}

function outstandingAccounts(entries: Entry[], sale: boolean) {
  return groupedAccounts(entries.filter(e => isSale(e) === sale)).filter(account => account.pending > 0)
}

function balanceReminder({ group: [{ name, village }], purchases, paid, pending }: ReturnType<typeof groupedAccounts>[number], sale: boolean) {
  return whatsapp(sale
    ? `*Mandi Khata · Payment Reminder*\nHello ${name}, your outstanding balance for goods purchased in ${village} is *${money(pending)}*.\nTotal sales: ${money(purchases)}\nPayments received: ${money(paid)}\nPlease arrange payment of the remaining balance. Thank you.`
    : `*Mandi Khata · Supplier Balance*\nHello ${name}, the balance we owe you for purchases in ${village} is *${money(pending)}*.\nTotal purchases: ${money(purchases)}\nAlready paid: ${money(paid)}\nThank you.`)
}

function registerDocument(entries: Entry[], sale: boolean, periodLabel?: string): KhataDocument {
  const sum = totals(entries)
  return {
    title: sale ? 'Sales register' : 'Purchase register',
    subtitle: `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} · ${periodLabel ?? displayDate(dateKey())}`,
    sections: [{ title: 'Totals for this list', rows: [
      [sale ? 'Total sales' : 'Total purchases', money(sum.purchases)],
      [sale ? 'Amount received' : 'Amount paid', money(sum.paid)],
      [sale ? 'Due from buyers' : 'Due to suppliers', money(sum.pending)],
      ['Total net weight', bothWeights(sum.net)],
    ] }, ...entries.map(e => {
      const a = amounts(e)
      return { title: `${e.name} · ${displayDate(e.date)}`, rows: [
        ['Village', e.village], ['Goods', e.goods || 'Not specified'], ['Net weight', bothWeights(n(e.net))], ['Final total', money(a.total)], [settlementLabel(e), money(a.paid)], ['Balance due', money(a.due)],
      ] } satisfies KhataDocument['sections'][number]
    })],
  }
}

function DebitCredit({ entries, openDocument }: { entries: Entry[]; openDocument: (doc: KhataDocument) => void }) {
  const sides = ([
    { title: 'Debit · Due from buyers', explanation: 'Buyers who still owe you for sales.', sale: true },
    { title: 'Credit · Due to suppliers', explanation: 'Suppliers you still owe for purchases.', sale: false },
  ] as const).map(side => ({ ...side, accounts: outstandingAccounts(entries, side.sale) }))
  const sideTotal = (accounts: ReturnType<typeof groupedAccounts>) => round(accounts.reduce((sum, item) => sum + item.pending, 0))
  const statement: KhataDocument = {
    title: 'Debit / Credit statement', subtitle: `Outstanding balances as of ${displayDate(dateKey())}`,
    sections: sides.map(({ title, accounts }) => ({
      title, rows: [['Total outstanding', money(sideTotal(accounts))], ...accounts.map(({ group: [party], pending }): DocumentRow => [`${party.name} · ${party.village}`, money(pending)])],
    })),
  }
  return <>
    <SectionTitle eyebrow="Outstanding accounts" title="Debit / Credit" description="See who owes you for sales and whom you owe for purchases." />
    <button className={secondary} type="button" onClick={() => openDocument(statement)}><Icon name="print" size={17} /> Print / Share Statement</button>
    <p className="mt-2 mb-4 text-sm text-muted">WhatsApp opens a prepared message. Choose the recipient and send it there.</p>
    <div className="space-y-4">{sides.map(({ title, explanation, accounts, sale }) => <section key={title} className={`${card} p-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h2 className="font-display text-lg font-extrabold">{title}</h2><strong className={sale ? 'text-forest' : 'text-danger'}>{money(sideTotal(accounts))}</strong></div>
      <p className="mt-1 text-sm text-muted">{explanation}</p>
      {accounts.length ? <ul className="mt-3 divide-y divide-line border-t border-line">{accounts.map(account => {
        const { id, group, pending } = account
        const [party] = group
        return <li className="space-y-2 py-3" key={id}>
          <div className="min-w-0"><p className="font-bold wrap-break-word">{party.name}</p><p className="text-sm text-muted">{party.village} · {money(pending)} {sale ? 'to receive' : 'to pay'}</p></div>
          <div className="flex flex-wrap gap-2">
            <a href={balanceReminder(account, sale)} target="_blank" rel="noreferrer" className={secondary}><Icon name="chat" size={17} /> {sale ? 'WhatsApp Reminder' : 'Share Balance on WhatsApp'}</a>
            <button className={secondary} type="button" onClick={() => openDocument({ ...registerDocument(group, sale), title: sale ? 'Buyer statement' : 'Supplier statement', subtitle: `${party.name} · ${party.village}` })}>View Statement</button>
          </div>
        </li>
      })}</ul> : <p className="mt-3 rounded-xl bg-paper px-3 py-2.5 text-sm text-muted">No outstanding {sale ? 'buyer' : 'supplier'} balances.</p>}
    </section>)}</div>
  </>
}

function Khata({ entries, openDocument }: { entries: Entry[]; openDocument: (doc: KhataDocument) => void }) {
  const accounts = groupedAccounts(entries)
  return <>
    <SectionTitle eyebrow="Party accounts" title="Khata balances" description="Track what’s been paid and what’s still due, party by party." />
    <button type="button" className={`${secondary} mb-4`} onClick={() => openDocument(registerDocument(entries, false))}><Icon name="print" size={17} /> Print / Share Purchases</button>
    <div className="space-y-3">{accounts.length === 0 && <Empty text="Party balances will appear after your first entry." />}{accounts.map(account => {
      const { id, group, purchases, paid, pending } = account
      const [{ name, village }] = group
      return <article className={`${card} p-4`} key={id}>
        <div className="flex items-center gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-mist text-forest"><Icon name="wallet" size={18} /></div><div className="min-w-0"><h2 className="font-display text-lg font-bold break-words">{name}</h2><p className="text-sm text-muted">{village} · {group.length} {group.length === 1 ? 'entry' : 'entries'}</p></div></div>
        <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3"><Stat label="Total purchases" value={money(purchases)} /><Stat label="Total paid" value={money(paid)} /><Stat label="Net pending" value={money(pending)} className={pending > 0 ? 'text-danger' : 'text-forest'} /></dl>
        {pending > 0 && <a href={balanceReminder(account, false)} target="_blank" rel="noreferrer" className={`${secondary} mt-3`}><Icon name="chat" size={17} /> Share Balance on WhatsApp</a>}
      </article>
    })}</div>
  </>
}

function exportCsv(entries: Entry[]) {
  const headers = ['Date', 'Name', 'Village', 'Party Type', 'Quantity (katta)', 'Gross Weight (kg)', 'Net Weight (kg)', 'Rate (INR/kg)', 'Base Amount (INR)', 'Commission (INR)', 'Labor (INR)', 'Bardana (INR)', 'Final Total (INR)', 'Amount Paid (INR)', 'Balance Due (INR)', 'Payment Status', 'Payment Modes', 'Gross Weight (quintal)', 'Net Weight (quintal)', 'Labor Rate (INR/katta)', 'Bardana Rate (INR/katta)', 'Transaction Type', 'Goods', 'Amount Received (INR)']
  const rows = entries.map(e => {
    const a = amounts(e)
    const safe = (value: string) => /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value
    const sale = isSale(e)
    return [e.date, safe(e.name), safe(e.village), e.party, n(e.quantity), n(e.gross), n(e.net), n(e.rate), a.base, a.commission, a.labor, a.bardana, a.total, sale ? '' : a.paid, a.due, a.status, [...new Set(e.payments.map(p => p.mode))].join(', '), quintals(n(e.gross)), quintals(n(e.net)), e.chargesPerKatta ? n(e.labor) : '', e.chargesPerKatta ? n(e.bardana) : '', sale ? 'Sale' : 'Purchase', safe(e.goods ?? ''), sale ? a.paid : '']
  })
  const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `mandi-khata-${dateKey()}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Summary({ entries, openDocument }: { entries: Entry[]; openDocument: (doc: KhataDocument) => void }) {
  const purchases = entries.filter(e => !isSale(e))
  const t = totals(purchases)
  const sales = totals(entries.filter(isSale))
  const metrics = [
    ['Total purchases', money(t.purchases), 'ledger'], ['Paid to suppliers', money(t.paid), 'wallet'],
    ['Total sales', money(sales.purchases), 'briefcase'], ['Received from buyers', money(sales.paid), 'wallet'],
    ['Due to suppliers', money(t.pending), 'wallet'], ['Due from buyers', money(sales.pending), 'wallet'],
    ['Purchased net weight', weight(t.net), 'wheat', weight(t.net, 'kg')], ['Sold net weight', weight(sales.net), 'wheat', weight(sales.net, 'kg')],
  ] as const
  return <>
    <SectionTitle eyebrow="Mandi overview" title="Summary" description="Purchase and sales totals, settlements, and outstanding balances." />
    <dl className="grid grid-cols-2 gap-3">{metrics.map(([label, value, icon, detail]) => <div key={label} className={`${card} p-4`}><div className="mb-3 grid size-10 place-items-center rounded-xl bg-mist text-forest"><Icon name={icon} size={18} /></div><Stat label={label} value={value} detail={detail} className="text-xl text-forest" /></div>)}</dl>
    <section className={`${card} mt-3 p-4`}><h2 className="font-display text-lg font-bold">Kissan / Vyapari split</h2><p className="mt-1 text-sm text-muted">Share of total purchase value</p>
      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-paper" aria-hidden="true">{parties.map((p, i) => <div key={p} className={i ? 'bg-[#436c9e]' : 'bg-[#467650]'} style={{ width: `${t.purchases ? totals(purchases.filter(e => e.party === p)).purchases / t.purchases * 100 : 0}%` }} />)}</div>
      <div className="mt-4 grid grid-cols-2 gap-3">{parties.map(p => { const list = purchases.filter(e => e.party === p); return <div key={p}><Badge value={p} /><p className="mt-1.5 font-bold break-words">{money(totals(list).purchases)}</p><p className="text-sm text-muted">{list.length} {list.length === 1 ? 'entry' : 'entries'}</p></div> })}</div>
    </section>
    <button type="button" className={`${primary} mt-4 w-full`} onClick={() => exportCsv(entries)}><Icon name="download" size={18} /> Export to CSV</button>
    <button type="button" className={`${secondary} mt-2 w-full`} onClick={() => openDocument({
      title: 'Mandi summary', subtitle: displayDate(dateKey()), sections: [
        { title: 'Purchases and sales', rows: metrics.map(([label, value, , detail]): DocumentRow => [label, detail ? `${value} (${detail})` : value]) },
        { title: 'Purchase split', rows: parties.map(p => [p, money(totals(purchases.filter(e => e.party === p)).purchases)]) },
      ],
    })}><Icon name="print" size={17} /> Print / Share Summary</button>
  </>
}

const filters = ['All', 'Kissan', 'Vyapari', 'Pending/Partial', 'Paid'] as const
type Filter = typeof filters[number]
const navigation = [{ name: 'Ledger', icon: 'ledger' }, { name: 'New Entry', icon: 'plus' }, { name: 'Khata', icon: 'wallet' }, { name: 'Summary', icon: 'chart' }] as const
const registers = [{ tab: 'Ledger', name: 'Purchases', icon: 'ledger' }, { tab: 'Sales', name: 'Sales', icon: 'briefcase' }, { tab: 'Debit / Credit', name: 'Debit / Credit', icon: 'wallet' }] as const
type LedgerPeriod = { kind: 'all' | 'today' } | { kind: 'day' | 'month'; value: string }
const periodOptions = [
  { kind: 'all', label: 'All dates' }, { kind: 'today', label: 'Today' },
  { kind: 'day', label: 'By day' }, { kind: 'month', label: 'By month' },
] as const
const months = Array.from({ length: 12 }, (_, i) => {
  const value = String(i + 1).padStart(2, '0')
  return { value, label: displayDate(`2000-${value}-01`, { month: 'long' }) }
})

function inPeriod(date: string, period: LedgerPeriod, today: string) {
  switch (period.kind) {
    case 'all': return true
    case 'today': return date === today
    case 'day': return date === period.value
    case 'month': return date.slice(0, 7) === period.value
  }
}

function PeriodFilter({ period, today, entries, onChange }: { period: LedgerPeriod; today: string; entries: Entry[]; onChange: (value: LedgerPeriod) => void }) {
  const year = period.kind === 'month' ? period.value.slice(0, 4) : today.slice(0, 4)
  const years = [...new Set([year, today.slice(0, 4), ...entries.map(entry => entry.date.slice(0, 4))])].sort((a, b) => b.localeCompare(a))
  function select(kind: LedgerPeriod['kind']) {
    if (kind === period.kind) return
    if (kind === 'month') onChange({ kind, value: (period.kind === 'day' ? period.value : today).slice(0, 7) })
    else if (kind === 'day') onChange({ kind, value: period.kind === 'month' && period.value !== today.slice(0, 7) ? `${period.value}-01` : today })
    else onChange({ kind })
  }
  return <fieldset className={`${card} mb-3 min-w-0 space-y-3 p-3 print:hidden`} aria-label="Filter by entry date">
    <div className="flex items-center gap-2 text-sm font-extrabold text-forest"><Icon name="calendar" size={18} /> Filter by entry date</div>
    <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-paper p-1 min-[400px]:grid-cols-4">
      {periodOptions.map(({ kind, label }) => <button key={kind} type="button" aria-pressed={period.kind === kind} onClick={() => select(kind)} className={`min-h-11 rounded-lg px-2 text-sm font-bold ${period.kind === kind ? 'bg-action text-white' : 'text-forest hover:bg-mist'}`}>{label}</button>)}
    </div>
    {period.kind === 'day' && <Input label="Entry date" type="date" value={period.value} onChange={value => onChange(value ? { kind: 'day', value } : { kind: 'all' })} />}
    {period.kind === 'month' && <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-2">
      <label className="min-w-0 text-sm font-bold">Month<select className={`${field} mt-1.5`} value={period.value.slice(5)} onChange={event => onChange({ kind: 'month', value: `${year}-${event.target.value}` })}>
        {months.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="min-w-0 text-sm font-bold">Year<select className={`${field} mt-1.5`} value={year} onChange={event => onChange({ kind: 'month', value: `${event.target.value}-${period.value.slice(5)}` })}>
        {years.map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
    </div>}
  </fieldset>
}

function PortableBackup({ backup, disabled }: { backup: DeviceLedger | ReturnType<typeof useLedgerBackup>; disabled: boolean }) {
  const picker = useRef<HTMLInputElement>(null)
  const restoreButton = useRef<HTMLButtonElement>(null)
  const [reading, setReading] = useState(false)
  const [file, setFile] = useState<{ name: string; entries: Entry[] } | null>(null)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const preview = file ? planBackupRestore(backup.entries, file.entries) : null
  const cloud = 'authenticate' in backup ? backup : null

  async function choose(selected: File) {
    setFile(null)
    setMessage(null)
    if (selected.size > maxBackupFileBytes) {
      setMessage({ text: 'This backup exceeds 12 MB. Choose a smaller Mandi Khata JSON backup.', error: true })
      return
    }
    setReading(true)
    try {
      const entries = parseBackupFile(await selected.text())
      if (!entries) setMessage({ text: 'This is not a valid Mandi Khata backup. Choose the original .json file, not a CSV or PDF.', error: true })
      else setFile({ name: selected.name, entries })
    } catch {
      setMessage({ text: 'The file could not be read. Download it to your phone and try again.', error: true })
    } finally { setReading(false) }
  }

  return <section aria-labelledby="backup-file-title" className="space-y-3 rounded-xl border border-line bg-paper p-3">
    <div>
      <h3 id="backup-file-title" className="font-display font-extrabold">Backup file</h3>
      <p className="mt-1 text-sm text-muted">{cloud
        ? 'Download the JSON file and save it in Google Drive or another folder you control. On another phone, download it from Drive and choose it here. No Google sign-in is needed in Mandi Khata.'
        : 'Entries stay in this browser. Download a JSON backup after important changes and keep it somewhere private. To move to another device, open this site there and restore the file.'}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={disabled} className={`${secondary} disabled:cursor-not-allowed`} onClick={backup.download}><Icon name="download" size={17} /> {backup.recoveryAvailable ? 'Download Unreadable Copy' : 'Download Device Backup'}</button>
      <button ref={restoreButton} type="button" aria-busy={reading} disabled={disabled} className={`${secondary} disabled:cursor-not-allowed`} onClick={() => { if (!reading) picker.current?.click() }}>{reading ? 'Reading File…' : 'Restore from Backup'}</button>
      <input ref={picker} type="file" hidden accept=".json,application/json" onChange={event => {
        const selected = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (selected) void choose(selected)
      }} />
    </div>
    {file && preview && <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
      <p className="text-sm font-bold wrap-break-word">{file.name}</p>
      <p role="status" className="text-sm text-muted">{preview.incoming.length} to restore · {preview.skipped} with matching IDs skipped. Existing entries and their payment history stay unchanged.</p>
      {preview.incoming.length > 0 && <p className="text-sm text-muted">{cloud?.account ? <>Saved on this device for <strong className="break-all text-ink">{cloud.account.email}</strong> and queued for cloud backup. If the cloud copy is newer, sync pauses and asks you which copy to use.</> : cloud ? 'Saved only in this browser. To back up restored entries to your cloud account, sign in and restore the file there.' : 'Restored entries will be saved only in this browser. This does not change the original backup file.'}</p>}
      <div className="flex flex-wrap gap-2">
        {preview.incoming.length > 0 && <button type="button" disabled={disabled} className={`${primary} text-sm disabled:cursor-not-allowed`} onClick={async () => {
          const result = await backup.restore(file.entries, backup.entries)
          if ('error' in result && typeof result.error === 'string') { setMessage({ text: result.error, error: true }); return }
          setFile(null)
          restoreButton.current?.focus()
          setMessage({ text: `${result.added} ${result.added === 1 ? 'entry' : 'entries'} restored on this device. ${result.skipped ? `${result.skipped} already present and kept unchanged.` : ''}` })
        }}>Restore {preview.incoming.length} {preview.incoming.length === 1 ? 'Entry' : 'Entries'}</button>}
        <button type="button" className={secondary} onClick={() => { setFile(null); setMessage(null); restoreButton.current?.focus() }}>{preview.incoming.length ? 'Cancel' : 'Done'}</button>
      </div>
    </div>}
    {message && <p role={message.error ? 'alert' : 'status'} className={`text-sm font-bold ${message.error ? 'text-danger' : 'text-forest'}`}>{message.text}</p>}
  </section>
}

function BackupControls({ backup, dismiss }: { backup: ReturnType<typeof useLedgerBackup>; dismiss: () => void }) {
  const [create, setCreate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = !!backup.account && backup.phase !== 'expired'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const error = await backup.authenticate(create ? 'signup' : 'login', String(data.get('email')), String(data.get('password')))
      setError(error)
      if (!error) dismiss()
    } finally { setBusy(false) }
  }
  return <div className="space-y-3">
    <PortableBackup key={backup.account?.id ?? 'local'} backup={backup} disabled={busy || backup.phase === 'checking'} />
    <h3 className="font-display font-extrabold">Cloud account</h3>
    {signedIn ? <>
      <p className="text-sm text-muted">Signed in as <strong className="break-all text-ink">{backup.account?.email}</strong>. The app keeps a copy here and backs it up when connected.</p>
      <div className="flex flex-wrap gap-2">
        <button className={primary} type="button" onClick={backup.sync}>Sync Now</button>
        <button className={secondary} type="button" disabled={busy} onClick={async () => {
          setBusy(true)
          const error = await backup.authenticate('logout')
          setError(error)
          setBusy(false)
          if (!error) dismiss()
        }}>Sign Out</button>
      </div>
    </> : <>
      <p className="text-sm text-muted">{backup.phase === 'expired' ? 'Sign in again to sync the copy already on this device.' : 'Sign in on any device to recover your private cloud ledger. Entries made without signing in stay separate on this device.'}</p>
      <form className="space-y-3" onSubmit={submit}>
        <label className="block text-sm font-bold">Email<input className={`${field} mt-1`} name="email" type="email" autoComplete="email" maxLength={254} defaultValue={backup.account?.email ?? ''} required /></label>
        <label className="block text-sm font-bold">Password<input className={`${field} mt-1`} name="password" type="password" minLength={8} maxLength={128} autoComplete={create ? 'new-password' : 'current-password'} required /></label>
        <div className="flex flex-wrap gap-2">
          <button className={primary} type="submit" disabled={busy}>{busy ? 'Please wait…' : create ? 'Create Account' : 'Sign In'}</button>
          <button className={secondary} type="button" aria-pressed={create} disabled={busy} onClick={() => { setCreate(!create); setError('') }}>{create ? 'Use Existing Account' : 'Create an Account'}</button>
        </div>
      </form>
    </>}
    {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}
  </div>
}

export default function App() {
  return <LedgerRegister backup={useLedgerBackup()} />
}

export function LedgerRegister({ backup }: { backup: DeviceLedger | ReturnType<typeof useLedgerBackup> }) {
  const cloud = 'authenticate' in backup ? backup : null
  const { entries, setEntries, storageError } = backup
  const [showBackup, setShowBackup] = useState(false)
  const [darkMode, setDarkMode] = useState(false)
  const [themeReady, setThemeReady] = useState(false)
  const [tab, setTab] = useState<Tab>('Ledger')
  const [filter, setFilter] = useState<Filter>('All')
  const [period, setPeriod] = useState<LedgerPeriod>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState('')
  const [editingId, setEditingId] = useState('')
  const [draft, setDraft] = useState(blank)
  const [modal, setModal] = useState<{ type: 'pay' | 'delete'; id: string } | null>(null)
  const [doc, setDoc] = useState<KhataDocument | null>(null)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    setDarkMode(loadTheme())
    setThemeReady(true)
  }, [])
  useEffect(() => {
    if (!themeReady) return
    const theme = darkMode ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem(themeKey, theme) } catch { /* The toggle still works for this visit. */ }
  }, [darkMode, themeReady])
  useEffect(() => {
    setTab('Ledger')
    setPeriod({ kind: 'all' })
    setEditingId('')
    setExpanded('')
    setDraft(blank())
    setModal(null)
    setDoc(null)
  }, [cloud?.account?.id])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const current = entries.find(e => e.id === editingId)
  const selected = entries.find(e => e.id === modal?.id)
  const salesView = tab === 'Sales'
  const registerEntries = entries.filter(e => isSale(e) === salesView)
  const today = dateKey()
  const periodLabel = period.kind === 'day' ? displayDate(period.value)
    : period.kind === 'month' ? displayDate(`${period.value}-01`, { month: 'long', year: 'numeric' })
    : period.kind === 'today' ? `Today · ${displayDate(today)}` : undefined
  const matching = registerEntries.filter(e => {
    if (!inPeriod(e.date, period, today)) return false
    const status = amounts(e).status
    const match = filter === 'All' || filter === e.party || (filter === 'Paid' && status === 'Paid') || (filter === 'Pending/Partial' && status !== 'Paid')
    return match && `${e.name} ${e.village} ${e.goods ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())
  }).sort((a, b) => b.date.localeCompare(a.date))
  const overview = totals(matching)

  function go(next: Tab) {
    if (next === tab) return
    if (next === 'New Entry') { setEditingId(''); setDraft(blank(salesView ? 'sale' : 'purchase')) }
    if (next === 'Ledger' || next === 'Sales') { setFilter('All'); setQuery('') }
    setTab(next)
    window.scrollTo(0, 0)
  }
  function edit(entry: Entry) {
    const first = entry.payments.find(p => p.initial)
    const quantity = n(entry.quantity)
    const charges = !entry.chargesPerKatta && quantity > 0
      ? { chargesPerKatta: true, labor: entry.labor ? String(n(entry.labor) / quantity) : '', bardana: entry.bardana ? String(n(entry.bardana) / quantity) : '' }
      : {}
    setDraft({ ...entry, ...charges, status: amounts(entry).status, paid: first ? String(first.amount) : '', mode: first?.mode ?? 'Cash' })
    setEditingId(entry.id)
    setTab('New Entry')
    window.scrollTo(0, 0)
  }
  async function save(value: number, weights: Pick<Entry, 'gross' | 'net'>) {
    const { status: _status, mode, paid: _paid, ...data } = draft
    const first = current?.payments.find(p => p.initial)
    const payments = [...(value > 0 ? [{ id: first?.id ?? crypto.randomUUID(), date: first?.date ?? draft.date, mode, amount: value, initial: true }] : []), ...(current?.payments.filter(p => !p.initial) ?? [])]
    const entry = { ...data, ...weights, name: draft.name.trim(), village: draft.village.trim(), goods: draft.goods?.trim(), payments, id: current?.id ?? crypto.randomUUID() }
    if (!await setEntries(prev => current ? prev.map(e => e.id === current.id ? entry : e) : [entry, ...prev])) return
    setEditingId('')
    setQuery('')
    setFilter('All')
    if (!inPeriod(entry.date, period, today)) {
      setPeriod(period.kind === 'month' ? { kind: 'month', value: entry.date.slice(0, 7) } : { kind: 'day', value: entry.date })
    }
    setExpanded(entry.id)
    setNotice(current ? 'Entry updated.' : isSale(entry) ? 'Sale saved to the register.' : 'Purchase saved to the ledger.')
    go(isSale(entry) ? 'Sales' : 'Ledger')
  }

  return <><div className={`min-h-dvh bg-[radial-gradient(var(--color-dot)_0.75px,transparent_0.75px)] bg-size-[22px_22px] sm:px-4 ${doc ? 'print:hidden' : ''}`}>
    <div className="mx-auto min-h-dvh max-w-[560px] bg-paper shadow-[0_0_52px_#263d2310] sm:border-x sm:border-line">
      <header className="flex items-center justify-between gap-2 border-b border-line bg-chrome px-4 py-3.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-action text-[#dce9c7]"><Icon name="wheat" size={22} /></div><div className="min-w-0"><p className="font-display text-xl leading-tight font-extrabold tracking-[-.045em]">Mandi Khata<span className="text-forest">.</span></p><p className="hidden text-xs font-bold tracking-[.10em] text-muted uppercase min-[370px]:block">Trading register</p></div></div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => setShowBackup(true)} className={`${secondary} print:hidden`}><Icon name="cloud" size={17} /> <span>Backup</span></button>
          <button type="button" aria-label="Dark mode" aria-pressed={darkMode} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDarkMode(previous => !previous)} className="grid size-11 place-items-center rounded-xl border border-line bg-surface text-forest hover:bg-mist print:hidden"><Icon name={darkMode ? 'sun' : 'moon'} size={19} /></button>
        </div>
      </header>
      <nav aria-label="Business registers" className="grid grid-cols-3 gap-1 border-b border-line bg-chrome px-3 py-1.5 sm:gap-2 sm:px-6 print:hidden">
        {registers.map(item => {
          const active = tab === item.tab || (tab === 'New Entry' && item.tab === (isSale(draft) ? 'Sales' : 'Ledger'))
          return <button key={item.tab} type="button" aria-current={active ? 'page' : undefined} onClick={() => go(item.tab)} className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-1.5 text-sm font-bold ${active ? 'bg-mist text-forest' : 'text-muted hover:bg-paper'}`}><Icon name={item.icon} size={16} className="hidden min-[380px]:block" />{item.name}</button>
        })}
      </nav>
      <div className="flex items-center justify-between gap-2 border-b border-line bg-chrome px-4 py-1.5 text-sm sm:px-6 print:hidden">
        <p role="status" className="flex items-center gap-2 text-muted"><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${cloud?.phase === 'synced' ? 'bg-forest' : 'bg-warning-text'}`} />
          {storageError ? 'Device storage needs attention' : cloud ? ({ checking: 'Checking cloud backup…', local: 'On this device only', syncing: 'Backing up to the cloud…', synced: 'Backed up to cloud', pending: 'Saved here · Cloud backup pending', expired: 'Sign in again to sync', conflict: 'Device and cloud copies differ' })[cloud.phase] : 'This browser only · Manual backup'}
        </p>
        <button type="button" onClick={() => setShowBackup(true)} className="flex min-h-11 shrink-0 items-center rounded-lg px-2 font-bold text-forest">{cloud ? (cloud.phase === 'local' || cloud.phase === 'expired' ? 'Sign In' : 'Manage') : 'Backup files'}</button>
      </div>
      <main className="px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-7">
        {storageError && <p role="alert" className="mb-4 text-sm font-bold text-danger">{storageError}</p>}
        {cloud?.cloudError && cloud.account && <p className="mb-4 text-sm text-muted">{cloud.cloudError}</p>}
        {cloud?.phase === 'conflict' && <div className={`${card} mb-4 space-y-2 p-3 print:hidden`}>
          <p className="text-sm text-muted">Another device changed the cloud ledger. Neither copy was overwritten.</p>
          <div className="flex flex-wrap gap-2"><button className={secondary} type="button" onClick={() => cloud.resolve('cloud')}>Open Cloud Copy</button><button className={secondary} type="button" onClick={() => cloud.resolve('device')}>Back Up Device Copy</button></div>
        </div>}
        {(tab === 'Ledger' || salesView) && <>
          <SectionTitle eyebrow={salesView ? 'Sales register' : 'Purchase register'} title={salesView ? 'Sales ledger' : 'Purchase ledger'} description={salesView ? 'Record who bought your goods and track what they still owe.' : 'Keep every mandi purchase and payment in order.'} />
          <PeriodFilter period={period} today={today} entries={entries} onChange={setPeriod} />
          <section aria-label="Ledger totals" className="relative isolate overflow-hidden rounded-[20px] border border-[#244d37] bg-[#163d2a] px-4 py-4 text-white shadow-[0_5px_14px_#1b462b20] sm:px-5">
            <GrainArt />
            <div className="relative">
              <p className="flex items-center gap-2 text-xs font-extrabold tracking-[.15em] text-[#dce9c9] uppercase"><span className="grid size-6 place-items-center rounded-full bg-[#315440]"><Icon name="wallet" size={14} /></span> {salesView ? 'Total due from buyers' : 'Total due to suppliers'}</p>
              <p className="mt-1.5 font-display text-[clamp(2rem,8vw,2.6rem)] leading-none font-bold tracking-[-.05em] break-words tabular-nums">{money(overview.pending)}</p>
              <p className="mt-2 text-sm font-semibold text-[#dce9c9]">{periodLabel ?? 'All dates'}{filter !== 'All' || query.trim() ? ' · Matching entries' : ''}</p>
              <dl className="mt-3.5 flex w-fit max-w-full flex-wrap gap-x-5 gap-y-2 border-t border-[#6a886d] pt-2.5 sm:gap-x-7"><div><dt className="text-sm text-[#dce9c9]">{salesView ? 'Total sales' : 'Total purchases'}</dt><dd className="font-bold tabular-nums">{money(overview.purchases)}</dd></div><div><dt className="text-sm text-[#dce9c9]">{salesView ? 'Total received' : 'Total paid'}</dt><dd className="font-bold tabular-nums">{money(overview.paid)}</dd></div></dl>
            </div>
          </section>
          <div className="mt-3 flex flex-wrap gap-2 print:hidden">
            {salesView && <button type="button" className={`${primary} text-sm`} onClick={() => go('New Entry')}><Icon name="plus" size={17} /> New Sale</button>}
            <button type="button" className={secondary} onClick={() => setDoc(registerDocument(matching, salesView, periodLabel))}><Icon name="print" size={17} /> Print / Share List</button>
          </div>
          <div className="sticky top-0 z-10 -mx-1.5 bg-paper/98 px-1.5 pt-4 pb-2 print:hidden">
            <div className="flex min-h-11 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 text-muted focus-within:border-forest"><Icon name="search" size={19} /><input type="search" aria-label="Search by name, village, or goods" placeholder="Search name, village, or goods..." value={query} onChange={e => setQuery(e.target.value)} className="min-h-11 w-full min-w-0 bg-transparent text-base text-ink placeholder:text-muted" /></div>
            <div aria-label="Filter ledger" role="group" className="mt-2 flex flex-wrap gap-x-1.5">{filters.filter(f => !salesView || (f !== 'Vyapari' && f !== 'Kissan')).map(f => <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className="min-h-11 rounded-full text-sm font-bold"><span className={`block rounded-full border px-2.5 py-1.5 sm:px-3 ${filter === f ? 'border-action bg-action text-white' : 'border-line bg-surface text-muted hover:bg-mist'}`}>{f}</span></button>)}</div>
          </div>
          <div className="mt-1 mb-2.5 flex flex-wrap items-center justify-between gap-1"><h2 className="font-display text-xl font-extrabold tracking-tight">{period.kind === 'all' && filter === 'All' && !query.trim() ? 'Recent entries' : 'Ledger entries'}</h2><span role="status" className="rounded-full bg-mist px-2.5 py-1 text-xs font-extrabold text-forest">{matching.length} {matching.length === 1 ? 'entry' : 'entries'}</span></div>
          <div className="space-y-2.5">{matching.length === 0 ? <Empty text={filter !== 'All' || query.trim() ? 'No entries match your search or filters.' : periodLabel ? `No ${salesView ? 'sales' : 'purchases'} for this period. Choose another date or select All dates.` : salesView ? 'No sales yet. Add a sale to start tracking buyers and amounts due.' : 'No purchases yet. Add a new entry to get started.'} /> : matching.map(entry => <LedgerCard key={entry.id} entry={entry} expanded={expanded === entry.id} toggle={() => setExpanded(expanded === entry.id ? '' : entry.id)} edit={() => edit(entry)} remove={() => setModal({ type: 'delete', id: entry.id })} payment={() => setModal({ type: 'pay', id: entry.id })} openReceipt={() => setDoc(receipt(entry))} />)}</div>
        </>}
        {tab === 'New Entry' && <EntryForm key={editingId || 'new'} draft={draft} update={patch => setDraft(prev => ({ ...prev, ...patch }))} entries={entries} editing={current} onSave={save} cancel={() => go(isSale(draft) ? 'Sales' : 'Ledger')} />}
        {tab === 'Debit / Credit' && <DebitCredit entries={entries} openDocument={setDoc} />}
        {tab === 'Khata' && <Khata entries={entries.filter(e => !isSale(e))} openDocument={setDoc} />}
        {tab === 'Summary' && <Summary entries={entries} openDocument={setDoc} />}
      </main>
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-20 mx-auto grid max-w-[560px] grid-cols-4 items-end gap-1 border border-line bg-chrome px-2 pt-1.5 pb-[calc(.35rem+env(safe-area-inset-bottom))] shadow-[0_-5px_25px_#1b402011] sm:px-4 print:hidden">
        {navigation.map(({ name, icon }) => <button type="button" key={name} aria-current={tab === name ? 'page' : undefined} onClick={() => go(name)} className={`relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1 text-xs font-extrabold sm:text-sm ${name === 'New Entry' || tab === name ? 'text-forest' : 'text-muted'}`}>
          <span className={name === 'New Entry' ? '-mt-4 grid size-11 place-items-center rounded-2xl border-2 border-chrome bg-action text-white shadow-[0_3px_9px_#193e3355]' : `grid h-7 w-11 place-items-center rounded-xl ${tab === name ? 'bg-mist' : ''}`}><Icon name={icon} size={name === 'New Entry' ? 23 : 19} /></span>{name}
        </button>)}
      </nav>
      <div role="status" className={notice ? 'fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-xl bg-action px-4 py-2.5 text-sm font-bold text-white shadow-lg' : 'sr-only'}>{notice}</div>
      {showBackup && <Modal title="Backup and restore" onClose={() => setShowBackup(false)}>{cloud
        ? <BackupControls backup={cloud} dismiss={() => setShowBackup(false)} />
        : <PortableBackup backup={backup} disabled={backup.phase === 'checking'} />}</Modal>}
      {doc && <Modal title="Print or share" onClose={() => setDoc(null)}><div className="space-y-3"><DocumentActions doc={doc} /><DocumentView doc={doc} /></div></Modal>}
      {selected && modal?.type === 'pay' && <Modal title={isSale(selected) ? 'Record payment received' : 'Record payment'} onClose={() => setModal(null)}><PaymentForm entry={selected} save={async payment => {
        if (!await setEntries(prev => prev.map(e => e.id === selected.id ? { ...e, payments: [...e.payments, payment] } : e))) return
        setModal(null)
        setNotice(isSale(selected) ? 'Collection recorded.' : 'Payment recorded.')
      }} /></Modal>}
      {selected && modal?.type === 'delete' && <Modal title="Delete entry?" onClose={() => setModal(null)}><p className="text-sm text-muted">The {isSale(selected) ? 'sale' : 'purchase'} for <strong>{selected.name}</strong> and its payment history will be deleted from this browser.</p><div className="mt-4 flex justify-end gap-2"><button className={secondary} type="button" onClick={() => setModal(null)}>Cancel</button><button className="inline-flex min-h-11 items-center justify-center rounded-xl bg-danger-action px-4 py-2 font-bold text-white hover:bg-[#812624]" type="button" onClick={async () => { if (!await setEntries(prev => prev.filter(e => e.id !== selected.id))) return; setModal(null); setNotice('Entry deleted.') }}>Delete Entry</button></div></Modal>}
    </div>
  </div>{doc && <div className="hidden print:block"><DocumentView doc={doc} /></div>}</>
}
