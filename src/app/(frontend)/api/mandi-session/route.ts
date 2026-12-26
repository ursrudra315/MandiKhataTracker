import { appAuth, cloudJson, isAppRequest } from '@/lib/app-auth'
import { isSessionOrigin, readSessionBody } from '@/lib/session-request'

export async function POST(request: Request) {
  if (!isAppRequest(request) || !isSessionOrigin(request, process.env.FIGMA_PUBLIC_URL)) {
    return cloudJson({ error: 'Request not allowed.' }, 403)
  }
  const parsed = await readSessionBody(request)
  if (!parsed.ok) return cloudJson({ error: parsed.status === 413 ? 'The sign-in request is too large.' : 'Invalid sign-in request.' }, parsed.status)
  const { body } = parsed
  const secure = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' || new URL(request.url).protocol === 'https:'
  if (body?.action === 'logout') {
    try {
      await appAuth.signOut(secure)
      return cloudJson({ ok: true })
    } catch {
      return cloudJson({ error: 'Could not sign out. Try again.' }, 503)
    }
  }
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = body?.password
  if ((body.action !== 'login' && body.action !== 'signup') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
    typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return cloudJson({ error: 'Enter a valid email and a password of 8–128 characters.' }, 400)
  }
  const create = body.action === 'signup'
  try {
    return cloudJson({ account: await appAuth.signIn(email, password, create, secure) })
  } catch {
    return cloudJson({ error: create ? 'Could not create the account. If it already exists, sign in instead.' : 'Could not sign in. Check your email and password, or try again in a minute.' }, 400)
  }
}
