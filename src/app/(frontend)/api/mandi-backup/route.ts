import { getPayload } from 'payload'
import config from '@/payload.config'
import { appAuth, cloudJson, isAppRequest } from '@/lib/app-auth'
import { emptySnapshot, isChangeId, parseEntries } from '@/lib/ledger-data'

async function getBackup(user: NonNullable<Awaited<ReturnType<typeof appAuth.currentUser>>>) {
  const payload = await getPayload({ config })
  const { docs: [head] } = await payload.find({
    collection: 'ledger-backups', user, overrideAccess: false, limit: 1, depth: 0,
    sort: '-revision', where: { owner: { equals: user.id } },
  })
  if (!head) return emptySnapshot()
  const entries = parseEntries(head.entries)
  if (!entries) throw new Error('Invalid cloud snapshot')
  return { entries, changeId: head.changeId, revision: head.revision }
}

export async function GET() {
  try {
    const user = await appAuth.currentUser()
    if (!user) return cloudJson({ account: null }, 401)
    return cloudJson({ account: { id: String(user.id), email: user.email }, snapshot: await getBackup(user) })
  } catch {
    return cloudJson({ error: 'Cloud backup is temporarily unavailable.' }, 503)
  }
}

export async function PUT(request: Request) {
  if (!isAppRequest(request)) return cloudJson({ error: 'Request not allowed.' }, 403)
  try {
    const user = await appAuth.currentUser()
    if (!user) return cloudJson({ error: 'Sign in again to sync.' }, 401)
    const raw = await request.text()
    if (raw.length > 4_000_000) return cloudJson({ error: 'This ledger is too large to sync. Download a local backup.' }, 413)
    const body = JSON.parse(raw)
    const entries = parseEntries(body?.entries)
    const { changeId, revision } = body ?? {}
    if (!entries || !isChangeId(changeId) || !Number.isSafeInteger(revision) || revision < 0 || body.accountId !== String(user.id)) {
      return cloudJson({ error: 'The local backup is not valid for this account.' }, 400)
    }
    const head = await getBackup(user)
    if (head.changeId === changeId) return cloudJson({ snapshot: head })
    if (head.revision !== revision) return cloudJson({ snapshot: head }, 409)
    const nextRevision = revision + 1
    const payload = await getPayload({ config })
    try {
      await payload.create({
        collection: 'ledger-backups', user, overrideAccess: false, depth: 0, context: { mandiBackup: true },
        data: { owner: user.id, revision: nextRevision, revisionKey: JSON.stringify([user.id, nextRevision]), changeId, entries },
      })
    } catch (error) {
      // The unique owner/revision key serializes competing updates.
      const latest = await getBackup(user)
      if (latest.changeId === changeId) return cloudJson({ snapshot: latest })
      if (latest.revision !== revision) return cloudJson({ snapshot: latest }, 409)
      throw error
    }
    return cloudJson({ snapshot: { entries, revision: nextRevision, changeId } })
  } catch {
    return cloudJson({ error: 'Could not back up this ledger. Your local copy was not changed.' }, 503)
  }
}
