import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInThisContext } from 'node:vm'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as ledger from '../src/lib/ledger-data.ts'
import * as sessionRequest from '../src/lib/session-request.ts'

const appPath = '../src/app/(frontend)/'

// Expose private helpers only in the test process. Production math and exports stay untouched.
function loadSource(relative, dependencies = {}, expose = '') {
  const url = new URL(relative, import.meta.url)
  const require = createRequire(url)
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(url, 'utf8') + expose, {
    fileName: url.pathname,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  runInThisContext(`(function(module,exports,require){${outputText}\n})`, { filename: url.pathname })(
    module, module.exports, id => Object.hasOwn(dependencies, id) ? dependencies[id] : require(id),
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
