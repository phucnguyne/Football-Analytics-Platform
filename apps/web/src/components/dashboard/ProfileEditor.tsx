'use client'

import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useFormatter, useNow, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { profileEditIntervalDays, profileNameMaxLength, type AccountProfile } from '@/lib/account/profile'
import type { DashboardData } from '@/lib/dashboard'

export function ProfileEditor({ profile, userId }: { profile: AccountProfile; userId: string }) {
  const t = useTranslations('Dashboard')
  const common = useTranslations('Common')
  const format = useFormatter()
  const now = useNow({ updateInterval: 30_000 })
  const [open, setOpen] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const client = useQueryClient()
  const nextEditAt = profile.nextEditAt ? new Date(profile.nextEditAt) : null
  const blocked = nextEditAt !== null && nextEditAt > now

  const save = useMutation({
    mutationFn: async (name: string) => {
      const response = await fetch('/api/account/profile', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: name }),
      })
      if (!response.ok && response.status !== 429) throw new Error(response.status === 400 ? 'invalidDisplayName' : 'save')
      const result: { profile: AccountProfile } = await response.json()
      return { ...result, limited: response.status === 429 }
    },
    onSuccess: async ({ profile: updated, limited }) => {
      const queryKey = ['dashboard', userId]
      await client.cancelQueries({ queryKey, exact: true })
      client.setQueryData<DashboardData>(queryKey, (current) => current && { ...current, profile: updated })
      setDisplayName(updated.displayName ?? '')
      if (!limited) setOpen(false)
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    save.mutate(displayName.trim())
  }

  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (value) {
        setDisplayName(profile.displayName ?? '')
        save.reset()
      }
      setOpen(value)
    }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="border-current bg-transparent text-action-foreground hover:bg-action-foreground/10 hover:text-action-foreground">
          {t('editProfile')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{t('editProfile')}</DialogTitle>
        <DialogDescription>{blocked ? t('profileEditAvailable', {
          date: format.dateTime(nextEditAt, { dateStyle: 'medium', timeStyle: 'short', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        }) : t('profileEditLimit', { days: profileEditIntervalDays })}</DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="profile-display-name">{t('displayName')}</Label>
            <Input id="profile-display-name" autoComplete="nickname" maxLength={profileNameMaxLength} required
              value={displayName} onChange={(event) => setDisplayName(event.target.value)} readOnly={blocked || save.isPending} />
          </div>
          {save.isError && <p role="alert" className="text-sm text-destructive">
            {save.error.message === 'invalidDisplayName' ? t('invalidDisplayName', { max: profileNameMaxLength }) : common('error')}
          </p>}
          <Button type="submit" disabled={blocked || save.isPending || !displayName.trim() || displayName.trim() === profile.displayName}>
            {save.isPending ? common('loading') : t('saveProfile')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
