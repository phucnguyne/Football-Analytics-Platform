'use client'

import { useTranslations } from 'next-intl'
import { competitions } from '@/lib/competition-seasons'
import { cn } from '@/lib/utils'

export function CompetitionSelector({ value, onChange, label, className }: {
  value: string
  onChange: (code: string) => void
  label?: string
  className?: string
}) {
  const t = useTranslations('Match')

  return (
    <select
      className={cn('h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring', className)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label ?? t('chooseLeague')}
    >
      {competitions.map(({ code, name, flag }) => (
        <option key={code} value={code}>{flag} {name}</option>
      ))}
    </select>
  )
}
