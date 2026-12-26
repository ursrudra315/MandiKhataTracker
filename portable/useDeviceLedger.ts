import { useEffect, useRef, useState } from 'react'
import { isEntryList, type DeviceLedger } from '../src/lib/device-ledger'
import { maxLedgerEntries, planBackupRestore, type Entry } from '../src/lib/ledger-data'

const key = 'mandi-portable-ledger-v1'
const stale = 'This ledger changed in another tab. Reload this page and review the latest ledger before saving.'

export function useDeviceLedger(): DeviceLedger {
  const [entries, setView] = useState<Entry[]>([])
  const [phase, setPhase] = useState<DeviceLedger['phase']>('checking')
  const [storageError, setError] = useState('')
  const [recoveryAvailable, setRecoveryAvailable] = useState(false)
  const saved = useRef<{ raw: string | null; entries: Entry[] } | null>(null)
  const recovery = useRef<string | null>(null)
  const saving = useRef(false)

  useEffect(() => {
    let raw: string | null = null
    try {
      raw = localStorage.getItem(key)
      const copy: unknown = raw === null ? [] : JSON.parse(raw)
      if (!isEntryList(copy)) throw new Error('Invalid saved ledger')
      saved.current = { raw, entries: copy }
      setView(copy)
    } catch {
      recovery.current = raw
      setRecoveryAvailable(raw !== null)
      setError(raw === null
        ? 'Browser storage is unavailable. No changes can be saved.'
        : 'The saved ledger could not be read. It was left untouched. Download the original copy before doing anything else.')
    }
    setPhase('local')
    const changed = (event: StorageEvent) => {
      if ((event.key === null || event.key === key) && saved.current && event.newValue !== saved.current.raw) setError(stale)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])

  async function setEntries(update: (previous: Entry[]) => Entry[]) {
    const before = saved.current
    if (!before || saving.current || before.entries !== entries) return false
    if (!navigator.locks) {
      setError('This browser cannot safely coordinate ledger saves. Open the HTTPS site in an up-to-date Chrome or Safari browser.')
      return false
    }
    saving.current = true
    try {
      return await navigator.locks.request(key, () => {
        if (localStorage.getItem(key) !== before.raw) {
          setError(stale)
          return false
        }
        const next = update(before.entries)
        const raw = JSON.stringify(next)
        localStorage.setItem(key, raw)
        if (localStorage.getItem(key) !== raw) throw new Error('Unconfirmed device write')
        saved.current = { raw, entries: next }
        setView(next)
        setError('')
        return true
      })
    } catch {
      setError('Could not save the ledger to this browser. Check available storage before trying again.')
      return false
    } finally {
      saving.current = false
    }
  }

  async function restore(incoming: Entry[], reviewed: Entry[]) {
    if (!saved.current || saved.current.entries !== reviewed) {
      return { added: 0, skipped: 0, error: 'The saved ledger is unavailable or has changed. Review the device copy before restoring.' }
    }
    const plan = planBackupRestore(reviewed, incoming)
    if (plan.incoming.length && reviewed.length + plan.incoming.length > maxLedgerEntries) {
      return { added: 0, skipped: plan.skipped, error: `This restore would exceed ${maxLedgerEntries.toLocaleString()} entries. No entries were added.` }
    }
    if (plan.incoming.length && !await setEntries(previous => [...plan.incoming, ...previous])) {
      return { added: 0, skipped: plan.skipped, error: 'Could not save the restore. Check the device storage message before trying again.' }
    }
    return { added: plan.incoming.length, skipped: plan.skipped }
  }

  function download() {
    if (!saved.current && recovery.current === null) return
    const exportedAt = new Date().toISOString()
    const stamp = exportedAt.slice(0, 19).replaceAll(':', '-')
    const original = recovery.current
    const blob = original !== null
      ? new Blob([original], { type: 'application/octet-stream' })
      : new Blob([JSON.stringify({ version: 1, exportedAt, entries: saved.current?.entries }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = original !== null ? `mandi-khata-original-${stamp}.txt` : `mandi-khata-backup-${stamp}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { entries, phase, storageError, recoveryAvailable, setEntries, restore, download }
}
