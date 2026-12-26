import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInThisContext } from 'node:vm'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as ledger from '../src/lib/ledger-data.ts'
import * as deviceLedger from '../src/lib/device-ledger.ts'
import * as sessionRequest from '../src/lib/session-request.ts'

const appPath = '../src/app/(frontend)/'

// Expose private helpers only in the test process. Production math and exports stay untouched.
function loadSource(relative, dependencies = {}, expose = '', globals = {}) {
  const url = new URL(relative, import.meta.url)
  const require = createRequire(url)
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(url, 'utf8') + expose, {
    fileName: url.pathname,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  runInThisContext(`(function(${['module', 'exports', 'require', ...Object.keys(globals)].join(',')}){${outputText}\n})`, { filename: url.pathname })(
    module, module.exports, id => Object.hasOwn(dependencies, id) ? dependencies[id] : require(id),
    ...Object.values(globals),
  )
  return module.exports
}

const { prices, amounts, totals, cleanWeight, quintals, groupedAccounts, outstandingAccounts, inPeriod, registerDocument, EntryForm } = loadSource(
  `${appPath}MandiApp.tsx`,
  { '@/lib/ledger-data': ledger, './useLedgerBackup': {} },
  '\nexport { prices, amounts, totals, cleanWeight, quintals, groupedAccounts, outstandingAccounts, inPeriod, registerDocument, EntryForm }',
)

const entry = (fields = {}) => ({
  id: 'purchase-one', direction: 'purchase', party: 'Kissan', date: '2024-02-29',
  name: 'Supplier', village: 'Market', goods: 'Wheat', quantity: '5', gross: '200',
  net: '190', rate: '10', labor: '2', bardana: '1', commission: '2', unit: '%',
  chargesPerKatta: true, payments: [], ...fields,
})
const payment = (amount, id = 'payment-one') => ({ id, amount, date: '2024-03-01', mode: 'UPI' })

test('a standard Kissan purchase subtracts commission and labor and adds bardana', () => {
  assert.deepEqual(prices(entry()), { base: 1900, commission: 38, labor: 10, bardana: 5, total: 1857 })
})

test('Vyapari purchases and sales add charges, with fixed or percentage commission', () => {
  assert.equal(prices(entry({ party: 'Vyapari' })).total, 1953)
  assert.equal(prices(entry({ party: 'Vyapari', direction: 'sale', unit: '₹', commission: '25' })).total, 1940)
})

test('legacy flat charges are not multiplied, and empty charges are zero', () => {
  assert.equal(prices(entry({ chargesPerKatta: false })).total, 1861)
  assert.equal(prices(entry({ labor: '', bardana: '', commission: '' })).total, 1900)
})

test('historical precision: keep the existing half-paisa result and weight round trip', () => {
  assert.equal(prices(entry({ net: '1', rate: '10.075', labor: '', bardana: '', commission: '' })).total, 10.07)
  assert.equal(quintals(200), 2)
  assert.equal(cleanWeight(quintals(123.456789123) * 100), 123.4567891)
})

test('the actual weight form deducts two kg per katta and displays an unchanged legacy net', () => {
  const render = (record, editing) => renderToStaticMarkup(createElement(EntryForm, {
    draft: { ...record, status: 'Pending', paid: '', mode: 'Cash' },
    editing, entries: [], update() {}, onSave() {}, cancel() {},
  }))
  const record = entry({ gross: '199.75', quantity: '4.5', net: '188.5' })
  assert.match(render(record), /Equivalent:.*190\.75 kg/)
  assert.match(render(record, record), /Previously saved net weight/)
  assert.match(render(record, record), /Equivalent:.*188\.5 kg/)
})

test('historical legacy flat and per-katta representations retain their existing outputs', () => {
  const old = entry({ party: 'Vyapari', net: '1', rate: '10.01', quantity: '3', unit: '%', commission: '', labor: '1.004', bardana: '1.004' })
  assert.equal(prices({ ...old, chargesPerKatta: false }).total, 12.02)
  assert.equal(prices({ ...old, labor: '0.33466666666666667', bardana: '0.33466666666666667' }).total, 12.01)
})

test('payments accumulate, and pending, partial, paid and historical overpayment stay distinct', () => {
  assert.equal(amounts(entry()).status, 'Pending')
  assert.deepEqual(['Partial', 300, 1557], (() => {
    const a = amounts(entry({ payments: [payment(100), payment(200, 'payment-two')] }))
    return [a.status, a.paid, a.due]
  })())
  assert.equal(amounts(entry({ payments: [payment(1857)] })).status, 'Paid')
  assert.equal(amounts(entry({ payments: [payment(1858)] })).due, -1)
})

test('record edits and removal roll into totals, grouping and reports', () => {
  const initial = entry()
  const second = entry({ id: 'purchase-two', name: 'supplier', date: '2024-03-01', payments: [payment(250)] })
  assert.deepEqual(totals([initial, second]), { purchases: 3714, paid: 250, pending: 3464, net: 380 })
  assert.equal(groupedAccounts([initial, second]).length, 1)
  const edited = { ...second, rate: '11' }
  assert.equal(outstandingAccounts([edited], false)[0].pending, 1793.2)
  assert.deepEqual(totals([]), { purchases: 0, paid: 0, pending: 0, net: 0 })
  assert.match(registerDocument([edited], false, 'March 2024').subtitle, /March 2024/)
})

test('entry dates select exact days and calendar months, including leap day', () => {
  assert.equal(inPeriod('2024-02-29', { kind: 'day', value: '2024-02-29' }, '2024-03-01'), true)
  assert.equal(inPeriod('2024-03-01', { kind: 'month', value: '2024-02' }, '2024-03-01'), false)
  assert.equal(inPeriod('2025-02-01', { kind: 'month', value: '2024-02' }, '2024-03-01'), false)
  assert.equal(inPeriod('2024-03-01', { kind: 'today' }, '2024-03-01'), true)
})

test('JSON backups round-trip entries and payments; wrong versions and invalid records are rejected', () => {
  const saved = entry({ payments: [payment(250)] })
  assert.deepEqual(ledger.parseBackupFile(JSON.stringify({ version: 1, entries: [saved] })), [saved])
  assert.equal(ledger.parseBackupFile('{'), null)
  assert.equal(ledger.parseBackupFile(JSON.stringify({ version: 2, entries: [saved] })), null)
  for (const invalid of [null, entry({ name: ' ' }), entry({ date: '2024-02-30' }), entry({ net: '-2' }), entry({ payments: [payment(Infinity)] })]) {
    assert.equal(ledger.parseEntries([invalid]), null)
  }
  assert.equal(ledger.parseEntries([saved, saved]), null)
  assert.equal(ledger.parseEntries([entry({ payments: [payment(1), payment(2)] })]), null)
})

test('restore adds new IDs and does not replace existing payment history', () => {
  const current = entry({ payments: [payment(250)] })
  const next = entry({ id: 'purchase-new' })
  assert.deepEqual(ledger.planBackupRestore([current], [entry(), next]), { incoming: [next], skipped: 1 })
  assert.equal(current.payments[0].amount, 250)
})

const request = (body, headers = {}) => new Request('https://ledger.example/api/mandi-session', {
  method: 'POST', body, headers: { 'content-type': 'application/json', origin: 'https://ledger.example', ...headers },
})

test('session body reader accepts JSON objects and rejects missing, malformed, oversized and interrupted bodies', async () => {
  const { readSessionBody } = sessionRequest
  assert.deepEqual(await readSessionBody(request('{"action":"logout"}')), { ok: true, body: { action: 'logout' } })
  for (const body of [null, '{', '[]', 'null']) assert.deepEqual(await readSessionBody(request(body)), { ok: false, status: 400 })
  assert.deepEqual(await readSessionBody(request('{"value":"' + '₹'.repeat(2000) + '"}')), { ok: false, status: 413 })
  assert.deepEqual(await readSessionBody(request('{}', { 'content-length': '5000' })), { ok: false, status: 413 })
  const interrupted = new ReadableStream({ start(controller) { controller.error(new Error('client disconnected')) } })
  assert.deepEqual(await readSessionBody(new Request('https://ledger.example', { method: 'POST', body: interrupted, duplex: 'half' })), { ok: false, status: 400 })
})

test('session API returns handled failures and only forwards allowlisted login fields', async () => {
  let call
  const auth = loadSource('../src/lib/app-auth.ts', { 'next/headers': {}, payload: {}, '@/payload.config': {} })
  const { POST } = loadSource(`${appPath}api/mandi-session/route.ts`, {
    '@/lib/session-request': sessionRequest,
    '@/lib/app-auth': { ...auth, appAuth: {
      async signIn(...args) { call = args; return { id: 'user-one', email: args[0] } },
      async signOut() { throw Error('internal detail') },
    } },
  })
  const valid = await POST(request(JSON.stringify({ action: 'login', email: ' Trader@Example.com ', password: 'fixture-password', role: 'unused' })))
  assert.equal(valid.status, 200)
  assert.deepEqual(call, ['trader@example.com', 'fixture-password', false, true])
  assert.equal(valid.headers.get('cache-control'), 'private, no-store')
  assert.equal(valid.headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await POST(request('{}', { origin: 'https://unrelated.example' }))).status, 403)
  assert.equal((await POST(request('{'))).status, 400)
  const failed = await POST(request('{"action":"logout"}'))
  assert.equal(failed.status, 503)
  assert.deepEqual(await failed.json(), { error: 'Could not sign out. Try again.' })
})

test('backup reads fail closed for anonymous users and request only the authenticated owner', async () => {
  let user = null
  const filters = []
  const auth = loadSource('../src/lib/app-auth.ts', { 'next/headers': {}, payload: {}, '@/payload.config': {} })
  const { GET } = loadSource(`${appPath}api/mandi-backup/route.ts`, {
    '@/lib/app-auth': { ...auth, appAuth: { currentUser: async () => user } },
    '@/lib/ledger-data': ledger,
    '@/lib/session-request': sessionRequest,
    '@/payload.config': {},
    payload: { getPayload: async () => ({ find: async options => { filters.push(options); return { docs: [] } } }) },
  })
  assert.equal((await GET()).status, 401)
  assert.equal(filters.length, 0)
  for (const id of ['user-one', 'user-two']) {
    user = { id, email: `${id}@example.com`, collection: 'users' }
    const response = await GET()
    assert.equal(response.status, 200)
    assert.deepEqual(filters.at(-1).where, { owner: { equals: id } })
    assert.equal(filters.at(-1).overrideAccess, false)
    assert.equal(filters.at(-1).user, user)
  }
})

test('session origin checks current, configured preview and published origin fixtures', () => {
  const check = (headers, preview) => sessionRequest.isSessionOrigin(new Request('http://localhost:3000/api/mandi-session', { headers }), preview)
  assert.equal(check({}), false)
  assert.equal(check({ origin: 'null' }), false)
  assert.equal(check({ origin: 'http://localhost:3000' }), true)
  assert.equal(check({ origin: 'https://preview.example' }, 'https://preview.example/embed'), true)
  assert.equal(check({ origin: 'https://other.example' }, 'https://preview.example/embed'), false)
  assert.equal(check({ origin: 'https://ledger.example', host: 'ledger.example', 'sec-fetch-site': 'same-origin' }), true)
  assert.equal(check({ origin: 'https://ledger.example', host: 'ledger.example' }), false)
  assert.equal(check({ origin: 'https://ledger.example', 'x-forwarded-host': 'ledger.example', 'sec-fetch-site': 'same-origin' }), false)
})

test('bounded JSON reader counts streamed UTF-8 bytes independently of decoded characters', async () => {
  const bytes = new TextEncoder().encode('{"note":"₹"}')
  const split = n => new Request('https://ledger.example', {
    method: 'PUT', duplex: 'half',
    body: new ReadableStream({ start(stream) { stream.enqueue(bytes.slice(0, n)); stream.enqueue(bytes.slice(n)); stream.close() } }),
  })
  assert.deepEqual(await sessionRequest.readJsonObject(split(10), bytes.length), { ok: true, body: { note: '₹' } })
  assert.deepEqual(await sessionRequest.readJsonObject(split(10), bytes.length - 1), { ok: false, status: 413 })
  assert.deepEqual(await sessionRequest.readJsonObject(split(10), bytes.length, 11), { ok: false, status: 413 })
})

const dummyChange = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const dummyOwner = n => ({ id: `user-${n}`, email: `user-${n}@example.com`, collection: 'users' })

function backupApi() {
  const docs = []
  let failure
  const auth = loadSource('../src/lib/app-auth.ts', { 'next/headers': {}, payload: {}, '@/payload.config': {} })
  const { LedgerBackups: collection } = loadSource('../src/collections/LedgerBackups.ts', {
    payload: { APIError: Error }, '../lib/ledger-data': ledger,
  })
  const payload = {
    async find({ user, overrideAccess, where, ...options }) {
      assert.equal(options.collection, collection.slug)
      assert.equal(options.sort, '-revision')
      assert.equal(options.limit, 1)
      assert.equal(overrideAccess, false)
      const filter = collection.access.read({ req: { user } })
      assert.deepEqual(where, filter)
      return { docs: docs.filter(doc => doc.owner === filter.owner.equals).sort((a, b) => b.revision - a.revision).slice(0, 1) }
    },
    async create({ data, user, context, overrideAccess }) {
      assert.equal(overrideAccess, false)
      const req = { user, context }
      assert.equal(collection.access.create({ req }), true)
      const validated = collection.hooks.beforeValidate[0]({ data, req })
      assert.deepEqual(data, validated)
      if (failure === 'before') throw Error('fixture create failed')
      if (docs.some(doc => doc.revisionKey === validated.revisionKey)) throw Error('fixture unique revision')
      docs.push(validated)
      if (failure === 'after') throw Error('fixture response lost after create')
    },
  }
  const as = user => loadSource(`${appPath}api/mandi-backup/route.ts`, {
    '@/lib/app-auth': { ...auth, appAuth: { currentUser: async () => user } },
    '@/lib/ledger-data': ledger, '@/lib/session-request': sessionRequest,
    '@/payload.config': {}, payload: { getPayload: async () => payload },
  })
  return { docs, as, collection, fail(mode) { failure = mode } }
}

const put = (body, headers = {}) => new Request('https://ledger.example/api/mandi-backup', {
  method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...headers },
})
const envelope = (user, revision = 0, change = 1, entries = [entry()]) =>
  ({ accountId: user.id, revision, changeId: dummyChange(change), entries })

test('backup write rejects invalid envelopes, oversized or malformed bodies and anonymous requests without appending', async () => {
  const api = backupApi()
  const user = dummyOwner(1)
  const { PUT } = api.as(user)
  assert.equal((await api.as(null).PUT(put(envelope(user)))).status, 401)
  assert.equal((await PUT(put(envelope(user), { 'content-type': 'text/plain' }))).status, 403)
  assert.equal((await PUT(put('{'))).status, 400)
  assert.equal((await PUT(put('[]'))).status, 400)
  assert.equal((await PUT(put(envelope(user, Number.MAX_SAFE_INTEGER)))).status, 400)
  assert.equal((await PUT(put('{}', { 'content-length': '12000004' }))).status, 413)
  assert.equal((await PUT(put(JSON.stringify({ padding: '₹'.repeat(4_000_000) })))).status, 413)
  assert.deepEqual(api.docs, [])
})

test('mocked owners cannot cross-write, and stale and duplicate writes do not append', async () => {
  const api = backupApi()
  const a = dummyOwner(1), b = dummyOwner(2)
  const ownerA = api.as(a), ownerB = api.as(b)
  const saved = await ownerA.PUT(put(envelope(a)))
  assert.equal(saved.status, 200)
  const snapshot = (await saved.json()).snapshot
  assert.equal((await ownerB.PUT(put(envelope(a)))).status, 400)
  assert.deepEqual((await (await ownerB.GET()).json()).snapshot, ledger.emptySnapshot())
  const savedB = await ownerB.PUT(put(envelope(b, 0, 1, [entry({ id: 'second-owner' })])))
  assert.equal(savedB.status, 200)
  assert.deepEqual((await (await ownerA.GET()).json()).snapshot, snapshot)
  const stale = await ownerA.PUT(put(envelope(a, 0, 2)))
  assert.equal(stale.status, 409)
  assert.deepEqual((await stale.json()).snapshot, snapshot)
  const retry = await ownerA.PUT(put(envelope(a)))
  assert.equal(retry.status, 200)
  assert.deepEqual((await retry.json()).snapshot, snapshot)
  assert.equal(api.docs.length, 2)
  for (const collection of [undefined, 'admins', 'users']) {
    const req = { user: collection ? { ...a, collection } : undefined, context: {} }
    for (const operation of ['create', 'delete', 'update']) assert.equal(api.collection.access[operation]({ req }), false)
  }
})

test('mocked append contention preserves the winner and a lost acknowledgement is retryable', async () => {
  const api = backupApi()
  const user = dummyOwner(1)
  const { PUT } = api.as(user)
  const results = await Promise.all([PUT(put(envelope(user))), PUT(put(envelope(user, 0, 2)))])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  assert.deepEqual(await results[0].json(), await results[1].json())
  assert.equal(api.docs.length, 1)
  api.fail('before')
  assert.equal((await PUT(put(envelope(user, 1, 3)))).status, 503)
  assert.equal(api.docs.length, 1)
  api.fail('after')
  assert.equal((await PUT(put(envelope(user, 1, 3)))).status, 200)
  assert.equal((await PUT(put(envelope(user, 1, 3)))).status, 200)
  assert.equal(api.docs.length, 2)
})

const guestKey = 'mandi-khata-v1'
const accountKey = 'mandi-active-account-v1'
const cacheKey = owner => `mandi-backup-v1:${owner.id}`

// Run the actual hook logic with deterministic React slots and in-memory browser
// APIs. Nothing here opens the app, reads user storage, or starts a real request.
const lockQueues = new WeakMap()
function ledgerDevice(initial = new Map(), { lockSupport = true, portable = false } = {}) {
  const slots = []
  const effects = []
  const downloads = []
  let cursor = 0
  let view
  let network = async () => Response.json({}, { status: 401 })
  let quota = false
  let ignoreWrites = false
  const localStorage = {
    getItem: key => initial.get(key) ?? null,
    setItem(key, value) {
      if (quota) throw new DOMException('dummy quota exceeded', 'QuotaExceededError')
      if (ignoreWrites) return
      initial.set(key, value)
    },
    removeItem: key => initial.delete(key),
  }
  const { useLedgerBackup, useDeviceLedger } = loadSource(portable ? '../portable/useDeviceLedger.ts' : `${appPath}useLedgerBackup.ts`, {
    '@/lib/ledger-data': ledger,
    '@/lib/device-ledger': deviceLedger,
    '../src/lib/ledger-data': ledger,
    '../src/lib/device-ledger': deviceLedger,
    react: {
      useState(value) {
        const i = cursor++
        if (!(i in slots)) slots[i] = value
        return [slots[i], next => { slots[i] = next }]
      },
      useRef(value) {
        const i = cursor++
        return slots[i] ??= { current: value }
      },
      useCallback: fn => fn,
      useEffect: fn => effects.push(fn),
    },
  }, '', {
    localStorage,
    navigator: { locks: lockSupport ? {
      request(_name, work) {
        const next = (lockQueues.get(initial) ?? Promise.resolve()).then(work)
        lockQueues.set(initial, next.catch(() => {}))
        return next
      },
    } : undefined },
    fetch: (...args) => network(...args),
    window: { setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}, addEventListener() {}, removeEventListener() {} },
    URL: { createObjectURL(blob) { downloads.push(blob); return 'blob:fixture' }, revokeObjectURL() {} },
    document: { createElement: () => ({ click() {} }) },
  })
  function render() {
    cursor = 0
    effects.length = 0
    view = (portable ? useDeviceLedger : useLedgerBackup)()
    return view
  }
  return {
    render, downloads,
    async start() {
      render()
      effects[0]()
      // Let the startup sync finish (including Response.json).
      await new Promise(resolve => setImmediate(resolve))
      return render()
    },
    setQuota(value) { quota = value },
    ignoreWrites() { ignoreWrites = true },
    setNetwork(handler) { network = handler },
  }
}

test('mocked export creates a JSON file blob and restore retains previously stored payment history', async () => {
  const saved = entry({ payments: [payment(35)] })
  const source = ledgerDevice(new Map([[guestKey, JSON.stringify([saved])]]))
  const sourceView = await source.start()
  sourceView.download()
  assert.equal(source.downloads[0].type, 'application/json')
  const decoded = ledger.parseBackupFile(await source.downloads[0].text())
  assert.deepEqual(decoded, [saved])
  const prior = entry({ id: 'target-record', payments: [payment(100)] })
  const stored = new Map([[guestKey, JSON.stringify([prior])]])
  const target = ledgerDevice(stored)
  const targetView = await target.start()
  assert.deepEqual(await targetView.restore([...decoded, { ...prior, payments: [] }], targetView.entries), { added: 1, skipped: 1 })
  assert.deepEqual(JSON.parse(stored.get(guestKey)), [saved, prior])
})

test('mocked restore fails without changes on quota errors and detects a changed stored copy', async () => {
  const current = entry({ payments: [payment(150)] })
  const original = JSON.stringify([current])
  const stored = new Map([[guestKey, original]])
  const device = ledgerDevice(stored)
  const view = await device.start()
  const incoming = [entry({ id: 'incoming' })]
  device.setQuota(true)
  assert.match((await view.restore(incoming, view.entries)).error, /Could not save/)
  assert.deepEqual(device.render().entries, [current])
  assert.equal(stored.get(guestKey), original)
  const otherTab = JSON.stringify([entry({ id: 'other-tab' }), current])
  stored.set(guestKey, otherTab)
  device.setQuota(false)
  assert.match((await view.restore(incoming, view.entries)).error, /saved device copy has changed/)
  assert.equal(stored.get(guestKey), otherTab)
})

test('mocked hook retains the local copy across network failure and a cloud write conflict', async () => {
  const owner = dummyOwner(1)
  const pending = { revision: 3, changeId: dummyChange(1), entries: [entry()], dirty: true }
  const cloud = { revision: 4, changeId: dummyChange(2), entries: [entry({ id: 'remote-record' })] }
  const raw = JSON.stringify(pending)
  const stored = new Map([[accountKey, JSON.stringify(owner)], [cacheKey(owner), raw]])
  const device = ledgerDevice(stored)
  device.setNetwork(async () => { throw new TypeError('Failed to fetch') })
  const view = await device.start()
  assert.equal(view.phase, 'pending')
  assert.match(view.cloudError, /offline/)
  assert.equal(stored.get(cacheKey(owner)), raw)
  let writes = 0
  device.setNetwork(async (_path, { method, body }) => {
    if (method === 'GET') return Response.json({ account: owner, snapshot: { ...cloud, revision: 3 } })
    writes++
    assert.deepEqual(JSON.parse(body), { ...pending, accountId: owner.id })
    return Response.json({ snapshot: cloud }, { status: 409 })
  })
  await view.sync()
  assert.equal(writes, 1)
  assert.equal(device.render().phase, 'conflict')
  assert.equal(stored.get(cacheKey(owner)), raw)
})

test('mocked hook handles a lost acknowledgement without writing the same cloud revision again', async () => {
  const owner = dummyOwner(1)
  const cloud = { revision: 4, changeId: dummyChange(1), entries: [entry()] }
  const pending = { ...cloud, revision: 3, dirty: true }
  const stored = new Map([[accountKey, JSON.stringify(owner)], [cacheKey(owner), JSON.stringify(pending)]])
  const device = ledgerDevice(stored)
  const calls = []
  device.setNetwork(async (_path, { method }) => {
    calls.push(method)
    return Response.json({ account: owner, snapshot: cloud })
  })
  assert.equal((await device.start()).phase, 'synced')
  assert.deepEqual(calls, ['GET'])
  assert.deepEqual(JSON.parse(stored.get(cacheKey(owner))), cloud)
})

test('portable restore checks the selected file size before reading', () => {
  const { PortableBackup } = loadSource(`${appPath}MandiApp.tsx`, {
    '@/lib/ledger-data': ledger, './useLedgerBackup': {},
    react: { useRef: current => ({ current }), useState: initial => [initial, value => { if (value) messages.push(value) }] },
  }, '\nexport { PortableBackup }')
  const messages = []
  function find(node, type) {
    if (Array.isArray(node)) return node.map(child => find(child, type)).find(Boolean)
    if (node?.type === type) return node
    if (node?.props) return find(node.props.children, type)
  }
  const input = find(PortableBackup({ backup: { entries: [] }, disabled: false }), 'input')
  let read = false
  input.props.onChange({ currentTarget: { files: [{ size: ledger.maxBackupFileBytes + 1, text() { read = true; return '{}' } }] } })
  assert.equal(read, false)
  assert.match(messages.at(-1).text, /exceeds 12 MB/)
})

test('app action callbacks create, record payment, edit without losing history, and delete a dummy purchase', async () => {
  const device = ledgerDevice()
  await device.start()
  const state = []
  let cursor = 0
  const { LedgerRegister } = loadSource(`${appPath}MandiApp.tsx`, {
    '@/lib/ledger-data': ledger, './useLedgerBackup': { useLedgerBackup: device.render },
    react: {
      useState(value) {
        const i = cursor++
        if (!(i in state)) state[i] = typeof value === 'function' ? value() : value
        return [state[i], update => { state[i] = typeof update === 'function' ? update(state[i]) : update }]
      },
      useEffect() {},
    },
  }, '', { window: { scrollTo() {} } })
  function find(predicate) {
    function walk(node) {
      if (Array.isArray(node)) return node.map(walk).find(Boolean)
      if (!node?.props) return
      return predicate(node) ? node : walk(node.props.children)
    }
    cursor = 0
    const result = walk(LedgerRegister({ backup: device.render() }))
    assert.ok(result, 'required action is present')
    return result.props
  }
  const component = name => find(node => node.type.name === name)
  find(node => node.type === 'button' && node.props.children?.includes?.('New Entry')).onClick()
  const { id: _id, payments: _payments, ...draft } = entry()
  component('EntryForm').update(draft)
  await component('EntryForm').onSave(0, { gross: '200', net: '190' })
  assert.deepEqual(totals(device.render().entries), { purchases: 1857, paid: 0, pending: 1857, net: 190 })
  component('LedgerCard').payment()
  await component('PaymentForm').save(payment(250))
  component('LedgerCard').edit()
  component('EntryForm').update({ rate: '11' })
  await component('EntryForm').onSave(0, { gross: '200', net: '190' })
  const [edited] = device.render().entries
  assert.deepEqual(edited.payments, [payment(250)])
  assert.equal(amounts(edited).due, 1793.2)
  component('LedgerCard').remove()
  await find(node => node.type === 'button' && node.props.children === 'Delete Entry').onClick()
  assert.deepEqual(device.render().entries, [])
})

test('startup preserves invalid JSON and invalid shapes in place and exports exact original text', async () => {
  for (const damaged of ['{"dummy-record":', '[{"id":"incomplete"}]', 'null', '']) {
    const stored = new Map([[guestKey, damaged]])
    const device = ledgerDevice(stored)
    const view = await device.start()
    assert.match(view.storageError, /not be read/)
    assert.equal(view.recoveryAvailable, true)
    assert.equal(await view.setEntries(() => [entry()]), false)
    view.download()
    assert.equal(await device.downloads[0].text(), damaged)
    assert.equal(stored.get(guestKey), damaged)
  }
})

test('ordinary edits do not report persisted success on quota failure', async () => {
  const stored = new Map([[guestKey, JSON.stringify([entry()])]])
  const device = ledgerDevice(stored)
  const view = await device.start()
  device.setQuota(true)
  assert.equal(await view.setEntries(() => []), false)
  assert.deepEqual(device.render().entries, [entry()])
  assert.deepEqual(JSON.parse(stored.get(guestKey)), [entry()])
})

test('simultaneous tab writes serialize and the stale tab cannot overwrite the winner', async () => {
  const stored = new Map([[guestKey, JSON.stringify([entry()])]])
  const first = await ledgerDevice(stored).start()
  const stale = await ledgerDevice(stored).start()
  const results = await Promise.all([
    first.setEntries(records => [entry({ id: 'first-tab' }), ...records]),
    stale.setEntries(records => [entry({ id: 'stale-tab' }), ...records]),
  ])
  assert.deepEqual(results, [true, false])
  assert.deepEqual(JSON.parse(stored.get(guestKey)), [entry({ id: 'first-tab' }), entry()])
})

test('missing Web Locks and unconfirmed writes fail closed without changing the displayed ledger', async () => {
  const raw = JSON.stringify([entry()])
  const stored = new Map([[guestKey, raw]])
  for (const lockSupport of [false, true]) {
    const device = ledgerDevice(stored, { lockSupport })
    device.ignoreWrites()
    assert.equal(await (await device.start()).setEntries(() => []), false)
    assert.deepEqual(device.render().entries, [entry()])
    assert.equal(stored.get(guestKey), raw)
  }
})

test('startup does not normalize a valid legacy copy or rewrite samples and unknown fields on disk', async () => {
  const saved = entry({ name: 'A'.repeat(241), net: '123.456789123', futureField: { keep: true }, payments: [payment(35)] })
  const raw = JSON.stringify([saved, entry({ id: 'demo-1' })], null, 2)
  const stored = new Map([[guestKey, raw]])
  const view = await ledgerDevice(stored).start()
  assert.deepEqual(view.entries, [saved])
  assert.equal(stored.get(guestKey), raw)
})

test('an older cloud response does not replace a newer device ledger', async () => {
  const owner = dummyOwner(1)
  const raw = JSON.stringify({ revision: 4, changeId: dummyChange(3), entries: [entry()] })
  const stored = new Map([[accountKey, JSON.stringify(owner)], [cacheKey(owner), raw]])
  const device = ledgerDevice(stored)
  device.setNetwork(async () => Response.json({ account: owner, snapshot: ledger.emptySnapshot() }))
  const view = await device.start()
  assert.match(view.cloudError, /older revision/)
  assert.deepEqual(view.entries, [entry()])
  assert.equal(stored.get(cacheKey(owner)), raw)
})

test('portable restore works without network, keeps matching payments, and exports the same JSON format', async () => {
  const key = 'mandi-portable-ledger-v1'
  const existing = entry({ payments: [payment(35)] })
  const incoming = entry({ id: 'imported', payments: [payment(45)] })
  const stored = new Map([[key, JSON.stringify([existing])]])
  const device = ledgerDevice(stored, { portable: true })
  let requests = 0
  device.setNetwork(async () => { requests++; throw Error('portable ledger should not fetch') })
  const view = await device.start()
  const decoded = ledger.parseBackupFile(JSON.stringify({ version: 1, entries: [entry(), incoming] }))
  assert.deepEqual(await view.restore(decoded, view.entries), { added: 1, skipped: 1 })
  const reopened = await ledgerDevice(stored, { portable: true }).start()
  assert.deepEqual(reopened.entries, [incoming, existing])
  device.render().download()
  assert.deepEqual(ledger.parseBackupFile(await device.downloads[0].text()), [incoming, existing])
  assert.equal(requests, 0)
})

test('portable writes fail closed on stale-tab and quota failures', async () => {
  const key = 'mandi-portable-ledger-v1'
  const stored = new Map([[key, JSON.stringify([entry()])]])
  const first = ledgerDevice(stored, { portable: true })
  const other = ledgerDevice(stored, { portable: true })
  const a = await first.start()
  const b = await other.start()
  const latest = entry({ id: 'latest' })
  assert.deepEqual(await Promise.all([a.setEntries(() => [latest]), b.setEntries(() => [])]), [true, false])
  assert.deepEqual(JSON.parse(stored.get(key)), [latest])
  first.setQuota(true)
  assert.equal(await first.render().setEntries(() => []), false)
  assert.deepEqual(JSON.parse(stored.get(key)), [latest])
})

test('portable startup preserves an unreadable stored ledger and can download its original contents', async () => {
  const key = 'mandi-portable-ledger-v1'
  const damaged = '{"fixture":'
  const stored = new Map([[key, damaged]])
  const device = ledgerDevice(stored, { portable: true })
  const view = await device.start()
  assert.equal(view.recoveryAvailable, true)
  assert.equal(await view.setEntries(() => [entry()]), false)
  view.download()
  assert.equal(await device.downloads[0].text(), damaged)
  assert.equal(stored.get(key), damaged)
})
