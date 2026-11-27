import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'

export const ADMIN_SESSION_COOKIE = 'jw_admin_session'
const ADMIN_SESSION_PAYLOAD = 'jw-admin-session-v1'

function getConfiguredAdminToken() {
  return process.env.ADMIN_TOKEN ?? process.env.admin_token ?? ''
}

export function isAdminTokenConfigured() {
  return getConfiguredAdminToken().length > 0
}

export function isAdminTokenValid(candidate: string | null | undefined) {
  const expected = getConfiguredAdminToken()
  if (!candidate || !expected) return false

  const candidateBuffer = Buffer.from(candidate)
  const expectedBuffer = Buffer.from(expected)
  if (candidateBuffer.length !== expectedBuffer.length) return false

  return timingSafeEqual(candidateBuffer, expectedBuffer)
}

export function createAdminSessionCookieValue() {
  const expected = getConfiguredAdminToken()
  if (!expected) return ''
  return createHmac('sha256', expected).update(ADMIN_SESSION_PAYLOAD).digest('hex')
}

export function isAdminSessionCookieValid(value: string | null | undefined) {
  const expected = createAdminSessionCookieValue()
  if (!value || !expected) return false

  const candidateBuffer = Buffer.from(value)
  const expectedBuffer = Buffer.from(expected)
  if (candidateBuffer.length !== expectedBuffer.length) return false

  return timingSafeEqual(candidateBuffer, expectedBuffer)
}

function parseCookieHeader(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim()
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim())
    }
  }
  return null
}

export function isAdminRequestAuthorized(request: {
  headers: Headers
  cookies?: { get(name: string): { value: string } | undefined }
}) {
  const authHeader = request.headers.get('authorization')
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const bearerToken = authHeader.slice(7).trim()
    if (isAdminTokenValid(bearerToken)) return true
  }

  const headerToken = request.headers.get('x-admin-token')
  if (isAdminTokenValid(headerToken)) return true

  const cookieValue = request.cookies
    ? request.cookies.get(ADMIN_SESSION_COOKIE)?.value
    : parseCookieHeader(request.headers.get('cookie'), ADMIN_SESSION_COOKIE)

  return isAdminSessionCookieValid(cookieValue)
}
