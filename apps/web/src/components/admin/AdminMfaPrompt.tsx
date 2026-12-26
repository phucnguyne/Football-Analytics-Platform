'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function AdminMfaPrompt({ enrolled }: { enrolled: boolean }) {
  const t = useTranslations('Admin')
  const router = useRouter()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !/^\d{6}$/.test(code)) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/mfa', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
      })
      setCode('')
      if (!response.ok) setError(t(response.status === 429 ? 'mfaLimit' : 'mfaFailed'))
      else router.refresh()
    } catch {
      setError(t('mfaFailed'))
    } finally {
      setBusy(false)
    }
  }

  return <section className="mx-auto my-10 max-w-md space-y-4 border bg-card p-6" aria-labelledby="admin-mfa">
    <h1 id="admin-mfa" className="text-xl font-semibold">{t('mfaTitle')}</h1>
    <p className="text-sm text-muted-foreground">{t(enrolled ? 'mfaDescription' : 'mfaSetupRequired')}</p>
    {enrolled && <form onSubmit={submit} className="space-y-3">
      <label className="block space-y-1 text-sm">
        <span>{t('mfaCode')}</span>
        <Input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code}
          onChange={event => setCode(event.target.value.replace(/\D/g, ''))} required />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy || code.length !== 6}>{t('mfaVerify')}</Button>
    </form>}
  </section>
}
