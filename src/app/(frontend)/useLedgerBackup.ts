'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { emptySnapshot, maxLedgerEntries, planBackupRestore, withoutSamples, type CloudAccount, type Entry, type LedgerSnapshot } from '@/lib/ledger-data'

type LocalCopy = LedgerSnapshot & { dirty?: boolean }
type Phase = 'checking' | 'local' | 'syncing' | 'synced' | 'pending' | 'expired' | 'conflict'
const activeKey = 'mandi-active-account-v1'
const guestKey = 'mandi-khata-v1'
const cacheKey = (account: CloudAccount) => `mandi-backup-v1:${account.id}`
function read<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null } catch { return null }
}
const localGuest = () => {
  const entries = read<Entry[]>(guestKey)
  return { ...emptySnapshot(), entries: Array.isArray(entries) ? withoutSamples(entries) : [] }
}
function store(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
}
async function send(path: string, method: string, body?: object) {
  const response = await fetch(path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(15000),
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = await response.json()
  return { response, data }
}

export function useLedgerBackup() {
  const [entries, setView] = useState<Entry[]>([])
  const [account, setAccount] = useState<CloudAccount | null>(null)
  const [phase, setPhase] = useState<Phase>('checking')
  const [storageError, setStorageError] = useState(false)
  const [cloudError, setCloudError] = useState('')
  const active = useRef<CloudAccount | null>(null)
  const local = useRef<LocalCopy>(emptySnapshot())
  const conflict = useRef<LedgerSnapshot | null>(null)
  const busy = useRef(false)
  const authBusy = useRef(false)
  const sessionGeneration = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  const saveLocal = useCallback((copy: LocalCopy, requireStorage = false) => {
    try {
      const owner = active.current
      if (owner) store(cacheKey(owner), copy)
      else store(guestKey, copy.entries)
      setStorageError(false)
    } catch {
      if (requireStorage) return false
      setStorageError(true)
    }
    local.current = copy
    setView(copy.entries)
    return true
  }, [])

  const switchTo = useCallback((owner: CloudAccount | null) => {
    active.current = owner
    conflict.current = null
    setAccount(owner)
    try {
      if (owner) store(activeKey, owner)
      else localStorage.removeItem(activeKey)
    } catch { /* Local storage availability is reported by saveLocal. */ }
    saveLocal(owner ? read<LocalCopy>(cacheKey(owner)) ?? emptySnapshot() : localGuest())
  }, [saveLocal])

  const sync = useCallback(async () => {
    if (busy.current || authBusy.current) return
    busy.current = true
    const generation = sessionGeneration.current
    try {
      const { response, data } = await send('/api/mandi-backup', 'GET')
      if (sessionGeneration.current !== generation) return
      if (response.status === 401) {
        setPhase(active.current ? 'expired' : 'local')
        return
      }
      if (!response.ok) throw new Error(data.error)
      const owner: CloudAccount = data.account
      const cloud: LedgerSnapshot = data.snapshot
      if (active.current?.id !== owner.id) switchTo(owner)
      const pending = local.current
      if (!pending.dirty || (cloud.changeId && cloud.changeId === pending.changeId)) {
        if (pending.revision !== cloud.revision || pending.dirty) saveLocal(cloud)
        conflict.current = null
        setPhase('synced')
        setCloudError('')
        return
      }
      if (cloud.revision !== pending.revision) {
        conflict.current = cloud
        setPhase('conflict')
        return
      }
      setPhase('syncing')
      const result = await send('/api/mandi-backup', 'PUT', { ...pending, accountId: owner.id })
      if (active.current?.id !== owner.id || sessionGeneration.current !== generation) return
      if (result.response.status === 401) { setPhase('expired'); return }
      if (result.response.status === 409) {
        conflict.current = result.data.snapshot
        setPhase('conflict')
        return
      }
      if (!result.response.ok) throw new Error(result.data.error)
      const saved: LedgerSnapshot = result.data.snapshot
      const current = local.current
      const changedWhileSaving = current.changeId !== pending.changeId
      saveLocal(changedWhileSaving ? { ...current, revision: saved.revision } : saved)
      conflict.current = null
      setCloudError('')
      setPhase(changedWhileSaving ? 'pending' : 'synced')
      if (changedWhileSaving) window.setTimeout(() => void sync(), 100)
    } catch (error) {
      if (sessionGeneration.current !== generation) return
      setPhase(active.current ? 'pending' : 'local')
      setCloudError(error instanceof Error && error.message !== 'Failed to fetch'
        ? 'Could not sync with the cloud. Your local copy is unchanged.'
        : 'You appear to be offline. Try syncing again when connected.')
    } finally { busy.current = false }
  }, [saveLocal, switchTo])

  useEffect(() => {
    switchTo(read<CloudAccount>(activeKey))
    const check = () => void sync()
    const interval = window.setInterval(check, 20_000)
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    check()
    return () => {
      window.removeEventListener('online', check)
      window.removeEventListener('focus', check)
      window.clearInterval(interval)
      window.clearTimeout(timer.current)
    }
  }, [switchTo, sync])

  function setEntries(update: (prev: Entry[]) => Entry[], requireStorage = false) {
    const previous = local.current
    if (!saveLocal({ ...previous, entries: update(previous.entries), dirty: !!active.current, changeId: crypto.randomUUID() }, requireStorage)) return false
    if (active.current) {
      if (!conflict.current) setPhase('pending')
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void sync(), 700)
    }
    return true
  }

  function restore(incoming: Entry[], reviewed: Entry[]) {
    const current = local.current
    const owner = active.current
    const failure = { added: 0, skipped: 0 }
    if (authBusy.current || (owner?.id ?? null) !== (account?.id ?? null) || current.entries !== reviewed) {
      return { ...failure, error: 'The ledger changed. Review the updated preview before restoring.' }
    }
    const plan = planBackupRestore(current.entries, incoming)
    if (plan.incoming.length && current.entries.length + plan.incoming.length > maxLedgerEntries) {
      return { ...failure, error: `This restore would exceed ${maxLedgerEntries.toLocaleString()} entries. Your ledger is unchanged.` }
    }
    try {
      const stored = localStorage.getItem(owner ? cacheKey(owner) : guestKey)
      if (stored !== JSON.stringify(owner ? current : current.entries)) {
        return { ...failure, error: 'The saved device copy has changed or is unavailable. Reopen the app and review the backup again before restoring.' }
      }
    } catch {
      return { ...failure, error: 'Browser storage is unavailable. Your ledger is unchanged.' }
    }
    if (plan.incoming.length && !setEntries(previous => [...plan.incoming, ...previous], true)) {
      return { added: 0, skipped: plan.skipped, error: 'Could not save the file to this device. Your ledger is unchanged. Check available browser storage and try again.' }
    }
    return { added: plan.incoming.length, skipped: plan.skipped }
  }

  async function authenticate(action: 'login' | 'signup' | 'logout', email?: string, password?: string) {
    authBusy.current = true
    sessionGeneration.current += 1
    try {
      const { response, data } = await send('/api/mandi-session', 'POST', { action, email, password })
      if (!response.ok) return data.error ?? 'Cloud sign-in is unavailable.'
      switchTo(action === 'logout' ? null : data.account)
      setCloudError('')
      setPhase(action === 'logout' ? 'local' : 'checking')
      return ''
    } catch {
      return 'Could not reach the cloud. Check your connection and try again.'
    } finally {
      authBusy.current = false
      if (action !== 'logout' && active.current) window.setTimeout(() => void sync(), 250)
    }
  }

  function download() {
    const exportedAt = new Date().toISOString()
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt, entries: local.current.entries }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `mandi-khata-backup-${exportedAt.slice(0, 19).replaceAll(':', '-')}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function resolve(choice: 'cloud' | 'device') {
    const newer = conflict.current
    if (!newer || busy.current) return
    if (choice === 'cloud') {
      if (!window.confirm('Download your device copy as a backup and open the cloud copy?')) return
      download()
      saveLocal(newer)
      setPhase('synced')
    } else {
      if (!window.confirm('Make this device’s ledger the latest cloud copy? The previous cloud backup will be retained.')) return
      saveLocal({ ...local.current, revision: newer.revision })
      setPhase('pending')
    }
    conflict.current = null
    void sync()
  }

  return { entries, setEntries, account, phase, storageError, cloudError, authenticate, download, restore, sync, resolve }
}
