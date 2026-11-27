'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { KeyRound, Loader2, ShieldAlert } from 'lucide-react'

export function AdminLoginForm() {
  const router = useRouter()
  const [token, setToken] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token.trim()) {
      setError('Please enter the admin token.')
      return
    }

    setError(null)
    setSubmitting(true)

    try {
      const response = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })

      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string }
        setError(payload.error || 'Authentication failed.')
        return
      }

      setToken('')
      router.refresh()
    } catch {
      setError('Could not verify admin token. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-[65vh] max-w-md items-center px-4 py-16">
      <div className="w-full rounded-xl border border-border bg-card p-8 shadow-xl">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-subtle text-accent">
          <KeyRound className="h-6 w-6" />
        </div>
        <h1 className="font-display mt-4 text-center text-3xl font-semibold">
          Event Administration
        </h1>
        <p className="mt-2 text-center text-sm leading-6 text-muted-foreground">
          Enter your admin token to start a secure session.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-sm font-semibold">
            Admin token
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="Enter ADMIN_TOKEN"
              autoComplete="current-password"
              disabled={submitting}
              required
              className="mt-1.5 h-11 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
            />
          </label>

          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary btn-md w-full"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign in
          </button>
        </form>
      </div>
    </div>
  )
}
