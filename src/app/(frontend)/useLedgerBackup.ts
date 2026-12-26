'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { emptySnapshot, maxLedgerEntries, planBackupRestore, withoutSamples, type CloudAccount, type Entry, type LedgerSnapshot } from '@/lib/ledger-data'

type LocalCopy = LedgerSnapshot & { dirty?: boolean }
type Phase = 'checking' | 'local' | 'syncing' | 'synced' | 'pending' | 'expired' | 'conflict'
const activeKey = 'mandi-active-account-v1'
const guestKey = 'mandi-khata-v1'
const cacheKey = (account: CloudAccount) => `mandi-backup-v1:${account.id}`
const copyKey = (owner: CloudAccount | null) => owner ? cacheKey(owner) : guestKey
const staleMessage = 'This ledger changed in another tab. Your action was not saved. Reload this page and review the latest ledger before trying again.'
function isAccount(value: unknown): value is CloudAccount {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' &&
    !!value.id && 'email' in value && typeof value.email === 'string'
}
// Check the shape required to read the ledger, not the stricter cloud/import
// limits. Older device copies can contain values outside those limits.
function isEntryList(value: unknown): value is Entry[] {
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
function readCopy(raw: string | null, owner: CloudAccount | null): LocalCopy {
  if (raw === null) return emptySnapshot()
  const value = JSON.parse(raw)
  if (!owner && isEntryList(value)) return { ...emptySnapshot(), entries: withoutSamples(value) }
  if (owner && value && isEntryList(value.entries) && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    (value.changeId === null || typeof value.changeId === 'string') &&
    (value.dirty === undefined || typeof value.dirty === 'boolean')) return value
  throw new Error('Unreadable device copy')
}
function locked<T>(work: () => T) {
  // A compare-and-set without a cross-tab lock is not atomic. On browsers
  // without Web Locks, leave the ledger readable/exportable but do not write.
  return navigator.locks.request('mandi-ledger-device-v1', work)
}
function writeVerified(key: string, raw: string | null) {
  if (raw === null) localStorage.removeItem(key)
  else localStorage.setItem(key, raw)
  if (localStorage.getItem(key) !== raw) throw new Error('Device write not confirmed')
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
  const [storageError, setStorageError] = useState('')
  const [recoveryAvailable, setRecoveryAvailable] = useState(false)
  const [cloudError, setCloudError] = useState('')
  const active = useRef<CloudAccount | null>(null)
  const local = useRef<LocalCopy>(emptySnapshot())
  const rawCopy = useRef<string | null>(null)
  const accountRaw = useRef<string | null>(null)
  const recoveryRaw = useRef<string | null>(null)
  const loaded = useRef(false)
  const localBusy = useRef(false)
  const conflict = useRef<LedgerSnapshot | null>(null)
  const busy = useRef(false)
  const authBusy = useRef(false)
  const sessionGeneration = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  const currentDevice = useCallback(() => {
    return loaded.current && localStorage.getItem(activeKey) === accountRaw.current &&
      localStorage.getItem(copyKey(active.current)) === rawCopy.current
  }, [])

  const saveLocal = useCallback(async (copy: LocalCopy, preserve = false) => {
    const previous = local.current
    const generation = sessionGeneration.current
    try {
      return await locked(() => {
        if (!loaded.current) return false
        if (generation !== sessionGeneration.current || local.current !== previous || !currentDevice()) {
          setStorageError(staleMessage)
          return false
        }
        const key = copyKey(active.current)
        const raw = JSON.stringify(active.current ? copy : copy.entries)
        if (preserve && rawCopy.current !== null && rawCopy.current !== raw) {
          writeVerified(`${key}:recovery:${crypto.randomUUID()}`, rawCopy.current)
        }
        if (raw !== rawCopy.current) writeVerified(key, raw)
        rawCopy.current = raw
        local.current = copy
        setView(copy.entries)
        setStorageError('')
        return true
      })
    } catch {
      setStorageError('Could not save the ledger to this device. Check available storage and use an up-to-date browser.')
      return false
    }
  }, [currentDevice])

  const loadOwner = useCallback((owner: CloudAccount | null) => {
    loaded.current = false
    active.current = owner
    conflict.current = null
    setAccount(owner)
    recoveryRaw.current = null
    setRecoveryAvailable(false)
    try {
      rawCopy.current = localStorage.getItem(copyKey(owner))
      recoveryRaw.current = rawCopy.current
      local.current = readCopy(rawCopy.current, owner)
      recoveryRaw.current = null
      loaded.current = true
      setView(local.current.entries)
      setStorageError('')
    } catch {
      local.current = emptySnapshot()
      setView([])
      setRecoveryAvailable(recoveryRaw.current !== null)
      setStorageError('The saved device ledger could not be read. It was not replaced. Download the original copy if available; do not clear browser data.')
    }
  }, [])

  const switchTo = useCallback(async (owner: CloudAccount | null, generation: number) => {
    try {
      return await locked(() => {
        if (!loaded.current || generation !== sessionGeneration.current || !currentDevice()) {
          if (loaded.current) setStorageError(staleMessage)
          return false
        }
        const next = owner ? JSON.stringify(owner) : null
        if (next !== accountRaw.current) writeVerified(activeKey, next)
        accountRaw.current = next
        loadOwner(owner)
        return true
      })
    } catch {
      setStorageError('Could not switch the saved account on this device. Reload and check browser storage before continuing.')
      return false
    }
  }, [currentDevice, loadOwner])

  const sync = useCallback(async () => {
    if (busy.current || authBusy.current || !loaded.current) return
    busy.current = true
    const generation = sessionGeneration.current
    try {
      if (!currentDevice()) { setStorageError(staleMessage); return }
      const { response, data } = await send('/api/mandi-backup', 'GET')
      if (sessionGeneration.current !== generation) return
      if (response.status === 401) {
        setPhase(active.current ? 'expired' : 'local')
        return
      }
      if (!response.ok) throw new Error(data.error)
      const owner = data.account
      if (!isAccount(owner)) throw new Error('Invalid account')
      const cloud = readCopy(JSON.stringify(data.snapshot), owner)
      if (active.current?.id !== owner.id && !await switchTo(owner, generation)) return
      if (!loaded.current || sessionGeneration.current !== generation) return
      if (!currentDevice()) { setStorageError(staleMessage); return }
      const pending = local.current
      if (cloud.revision < pending.revision) {
        setCloudError('The cloud returned an older revision. The device ledger was kept unchanged.')
        setPhase('pending')
        return
      }
      if (!pending.dirty || (cloud.changeId && cloud.changeId === pending.changeId)) {
        if ((pending.revision !== cloud.revision || pending.dirty) && !await saveLocal(cloud)) {
          setPhase('pending')
          return
        }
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
        conflict.current = readCopy(JSON.stringify(result.data.snapshot), owner)
        setPhase('conflict')
        return
      }
      if (!result.response.ok) throw new Error(result.data.error)
      const saved = readCopy(JSON.stringify(result.data.snapshot), owner)
      const current = local.current
      const changedWhileSaving = current.changeId !== pending.changeId
      if (!await saveLocal(changedWhileSaving ? { ...current, revision: saved.revision } : saved)) {
        setPhase('pending')
        return
      }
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
  }, [currentDevice, saveLocal, switchTo])

  useEffect(() => {
    try {
      accountRaw.current = localStorage.getItem(activeKey)
      const owner: unknown = accountRaw.current === null ? null : JSON.parse(accountRaw.current)
      if (accountRaw.current !== null && !isAccount(owner)) throw new Error('Unreadable account')
      loadOwner(isAccount(owner) ? owner : null)
    } catch {
      loaded.current = false
      recoveryRaw.current = accountRaw.current
      setRecoveryAvailable(accountRaw.current !== null)
      setStorageError('The saved device account could not be read. No ledger was replaced. Do not clear browser data.')
    }
    setPhase(active.current ? 'pending' : 'local')
    const check = () => void sync()
    const onStorage = (event: StorageEvent) => {
      if (!loaded.current || (event.key !== null && event.key !== activeKey && event.key !== copyKey(active.current))) return
      try {
        if (!currentDevice()) setStorageError(staleMessage)
      } catch {
        setStorageError('Browser storage is unavailable. Your changes cannot be saved.')
      }
    }
    const interval = window.setInterval(check, 20_000)
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    window.addEventListener('storage', onStorage)
    check()
    return () => {
      window.removeEventListener('online', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('storage', onStorage)
      window.clearInterval(interval)
      window.clearTimeout(timer.current)
    }
  }, [currentDevice, loadOwner, sync])

  async function setEntries(update: (prev: Entry[]) => Entry[]) {
    if (localBusy.current || authBusy.current || !loaded.current) return false
    if (local.current.entries !== entries) {
      setStorageError('The ledger changed. Review the current entries before trying again.')
      return false
    }
    localBusy.current = true
    try {
      const previous = local.current
      if (!await saveLocal({ ...previous, entries: update(previous.entries), dirty: !!active.current, changeId: crypto.randomUUID() })) return false
      if (active.current) {
        if (!conflict.current) setPhase('pending')
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => void sync(), 700)
      }
      return true
    } finally {
      localBusy.current = false
    }
  }

  async function restore(incoming: Entry[], reviewed: Entry[]) {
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
      if (!currentDevice()) {
        return { ...failure, error: 'The saved device copy has changed or is unavailable. Reopen the app and review the backup again before restoring.' }
      }
    } catch {
      return { ...failure, error: 'Browser storage is unavailable. Your ledger is unchanged.' }
    }
    if (plan.incoming.length && !await setEntries(previous => [...plan.incoming, ...previous])) {
      return { added: 0, skipped: plan.skipped, error: 'Could not save the file to this device. Check the ledger status before trying again.' }
    }
    return { added: plan.incoming.length, skipped: plan.skipped }
  }

  async function authenticate(action: 'login' | 'signup' | 'logout', email?: string, password?: string) {
    if (authBusy.current || localBusy.current) return 'Wait for the current action to finish and try again.'
    // Do not change the cloud session if the browser cannot safely store the
    // corresponding account marker or the tab is looking at a stale copy.
    try {
      if (!navigator.locks || !currentDevice()) return 'The device ledger is unavailable or changed. Reload and check the device copy before signing in or out.'
    } catch {
      return 'Browser storage is unavailable. Check your device copy before continuing.'
    }
    authBusy.current = true
    sessionGeneration.current += 1
    try {
      const { response, data } = await send('/api/mandi-session', 'POST', { action, email, password })
      if (!response.ok) return data.error ?? 'Cloud sign-in is unavailable.'
      if (action !== 'logout' && !isAccount(data.account)) return 'The cloud account could not be read.'
      if (!await switchTo(action === 'logout' ? null : data.account, sessionGeneration.current)) {
        return 'The cloud session changed, but the device copy could not switch. Reload before making changes.'
      }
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
    const recovery = recoveryRaw.current
    if (recovery === null && !loaded.current) return
    const url = URL.createObjectURL(new Blob(
      [recovery ?? JSON.stringify({ version: 1, exportedAt, entries: local.current.entries }, null, 2)],
      { type: recovery === null ? 'application/json' : 'application/octet-stream' },
    ))
    const link = document.createElement('a')
    link.href = url
    const stamp = exportedAt.slice(0, 19).replaceAll(':', '-')
    link.download = recovery === null ? `mandi-khata-backup-${stamp}.json` : `mandi-khata-original-${stamp}.txt`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function resolve(choice: 'cloud' | 'device') {
    const newer = conflict.current
    if (!newer || busy.current || localBusy.current || authBusy.current) return
    if (choice === 'cloud') {
      if (!window.confirm('Download your device copy as a backup and open the cloud copy?')) return
      download()
      if (!await saveLocal(newer, true)) return
      setPhase('synced')
    } else {
      if (!window.confirm('Make this device’s ledger the latest cloud copy? The previous cloud backup will be retained.')) return
      if (!await saveLocal({ ...local.current, revision: newer.revision })) return
      setPhase('pending')
    }
    conflict.current = null
    void sync()
  }

  return { entries, setEntries, account, phase, storageError, recoveryAvailable, cloudError, authenticate, download, restore, sync, resolve }
}
