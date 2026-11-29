'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

const outcomes = {
  W: ['won', 'bg-design-accent text-design-ink'],
  D: ['drawn', 'bg-design-panel2 text-design-fg'],
  L: ['lost', 'bg-design-live text-white'],
} as const

export type TeamFormResult = keyof typeof outcomes

export function DesignFormPill({ result }: { result: TeamFormResult }) {
  const t = useTranslations('Export')
  const [name, color] = outcomes[result]
  return (
    <span title={t(name)} aria-label={t(name)} className={cn('grid size-5 shrink-0 place-items-center rounded-[4px] font-mono text-[10px] font-bold', color)}>
      {result}
    </span>
  )
}
