import { appAuth, cloudJson, isAppRequest } from '@/lib/app-auth'

export async function POST(request: Request) {
  if (!isAppRequest(request)) return cloudJson({ error: 'Request not allowed.' }, 403)
  const body = await request.json().catch(() => null)
  const secure = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' || new URL(request.url).protocol === 'https:'
  if (body?.action === 'logout') {
    await appAuth.signOut(secure)
    return cloudJson({ ok: true })
  }
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = body?.password
  if (!['login', 'signup'].includes(body?.action) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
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
