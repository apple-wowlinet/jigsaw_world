import { NextRequest, NextResponse } from 'next/server'
import {
  ADMIN_SESSION_COOKIE,
  createAdminSessionCookieValue,
  isAdminTokenConfigured,
  isAdminTokenValid,
} from '@/lib/admin-auth'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  if (!isAdminTokenConfigured()) {
    return NextResponse.json(
      { error: 'Admin access is not configured.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  let token = ''
  try {
    const body = await request.json() as { token?: unknown }
    token = typeof body?.token === 'string' ? body.token : ''
  } catch {
    return NextResponse.json(
      { error: 'Invalid request.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  if (!isAdminTokenValid(token)) {
    return NextResponse.json(
      { error: 'Invalid admin token.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const response = NextResponse.json(
    { ok: true },
    { headers: { 'Cache-Control': 'no-store' } }
  )
  response.cookies.set(ADMIN_SESSION_COOKIE, createAdminSessionCookieValue(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 12,
  })
  return response
}

export async function DELETE() {
  const response = NextResponse.json(
    { ok: true },
    { headers: { 'Cache-Control': 'no-store' } }
  )
  response.cookies.set(ADMIN_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  })
  return response
}
