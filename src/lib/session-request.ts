const sessionBodyLimit = 4096

export function isSessionOrigin(req: Request, previewUrl?: string) {
  const origin = req.headers.get('origin')
  if (!origin) return false
  const requestOrigin = new URL(req.url).origin
  if (origin === requestOrigin) return true
  if (previewUrl && URL.canParse(previewUrl) && origin === new URL(previewUrl).origin) return true
  // The published Make gateway forwards the viewer hostname in Host.
  const host = req.headers.get('host')
  return !!host && req.headers.get('sec-fetch-site') === 'same-origin' && origin === `https://${host}`
}

export function readSessionBody(req: Request) {
  return readJsonObject(req, sessionBodyLimit)
}

export async function readJsonObject(req: Request, maxBytes: number, maxCodeUnits = maxBytes): Promise<
  { ok: true; body: Record<string, unknown> } | { ok: false; status: 400 | 413 }
> {
  const length = req.headers.get('content-length')
  if (length && Number(length) > maxBytes) return { ok: false, status: 413 }
  if (!req.body) return { ok: false, status: 400 }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const reader = req.body.getReader()
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes) return { ok: false, status: 413 }
      text += decoder.decode(value, { stream: true })
      if (text.length > maxCodeUnits) return { ok: false, status: 413 }
    }
    text += decoder.decode()
    if (text.length > maxCodeUnits) return { ok: false, status: 413 }
    const body: unknown = JSON.parse(text)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400 }
    return { ok: true, body: body as Record<string, unknown> }
  } catch {
    return { ok: false, status: 400 }
  } finally {
    // Don't wait on a slow or disconnected request after rejecting it.
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
