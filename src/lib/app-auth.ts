import { cookies } from 'next/headers'
import { getPayload } from 'payload'
import config from '@/payload.config'

const cookieName = 'app-session'
const maxAge = 60 * 60 * 24 * 7

export function createAppAuth(collection: 'users') {
  return {
    async currentUser() {
      const token = (await cookies()).get(cookieName)?.value
      if (!token) return null
      const payload = await getPayload({ config })
      const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${token}` }) })
      return user?.collection === collection ? user : null
    },
    async signIn(email: string, password: string, create: boolean, secure: boolean) {
      const payload = await getPayload({ config })
      if (create) await payload.create({ collection, data: { email, password }, overrideAccess: false, context: { mandiSignup: true } })
      const result = await payload.login({ collection, data: { email, password }, overrideAccess: false })
      if (!result.token || !result.user) throw new Error('Sign-in failed')
      const store = await cookies()
      store.set(cookieName, result.token, { path: '/', httpOnly: true, sameSite: secure ? 'none' : 'lax', secure, partitioned: secure, maxAge })
      return { id: String(result.user.id), email }
    },
    async signOut(secure: boolean) {
      const store = await cookies()
      store.set(cookieName, '', { path: '/', httpOnly: true, secure, sameSite: secure ? 'none' : 'lax', partitioned: secure, maxAge: 0 })
    },
  }
}

export const appAuth = createAppAuth('users')

export function cloudJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
}

export function isAppRequest(req: Request) {
  return !['cross-site', 'same-site'].includes(req.headers.get('sec-fetch-site') ?? '') &&
    req.headers.get('content-type')?.split(';')[0].trim() === 'application/json'
}
