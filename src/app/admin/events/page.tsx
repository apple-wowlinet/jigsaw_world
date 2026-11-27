import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { Settings2 } from 'lucide-react'
import { AdminLoginForm } from '@/components/admin/AdminLoginForm'
import { EventManager } from '@/components/admin/EventManager'
import {
  ADMIN_SESSION_COOKIE,
  isAdminSessionCookieValid,
  isAdminTokenConfigured,
} from '@/lib/admin-auth'
import { fetchAdminEventsData } from '@/lib/admin-events'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Event Administration',
  robots: 'noindex, nofollow, noarchive',
}

function UnconfiguredMessage() {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl items-center px-4 py-16">
      <div className="w-full rounded-xl border border-border bg-card p-8 text-center shadow-xl">
        <Settings2 className="mx-auto h-11 w-11 text-accent" />
        <h1 className="font-display mt-4 text-3xl font-semibold">
          Admin access is not configured
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Set ADMIN_TOKEN and SUPABASE_SERVICE_ROLE_KEY in the server environment, then restart the application.
        </p>
      </div>
    </div>
  )
}

export default async function AdminEventsPage() {
  const configured = isAdminTokenConfigured()
  if (!configured) {
    return <UnconfiguredMessage />
  }

  const cookieStore = await cookies()
  const sessionCookie = cookieStore.get(ADMIN_SESSION_COOKIE)?.value
  if (!isAdminSessionCookieValid(sessionCookie)) {
    return <AdminLoginForm />
  }

  let data
  try {
    data = await fetchAdminEventsData()
  } catch (error) {
    console.error('Failed to initialize event administration:', error)
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-xl items-center px-4 py-16">
        <div className="w-full rounded-xl border border-destructive/25 bg-card p-8 text-center shadow-xl">
          <Settings2 className="mx-auto h-11 w-11 text-destructive" />
          <h1 className="font-display mt-4 text-3xl font-semibold">Event manager is unavailable</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Confirm SUPABASE_SERVICE_ROLE_KEY is set and apply migration 009_event_puzzles.sql.
          </p>
        </div>
      </div>
    )
  }

  return <EventManager initialData={data} />
}
