'use client'

import { useTranslations } from 'next-intl'
import { competitions } from '@/lib/competition-seasons'
import { cn } from '@/lib/utils'
import { DesignSelect } from '@/components/ui/DesignSelect'

export function CompetitionSelector({ value, onChange, label, className, design }: {
  value: string
  onChange: (code: string) => void
  label?: string
  className?: string
  design?: boolean
}) {
  const t = useTranslations('Match')
  const options = competitions.map(({ code, name, flag }) => <option key={code} value={code}>{design ? code + ' ·' : flag} {name}</option>)

  if (design) return (
    <DesignSelect label={label ?? t('competitionLabel')} className={className}
      aria-label={label ?? t('chooseLeague')} value={value} onChange={(event) => onChange(event.target.value)}>
      {options}
    </DesignSelect>
  )

  return (
    <select
      className={cn('h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring', className)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label ?? t('chooseLeague')}
    >
      {options}
    </select>
  )
}
