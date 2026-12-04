'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { RotateCcw } from 'lucide-react'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { Button } from '@/components/ui/button'
import { useTheme } from '@/providers/ThemeProvider'

export function ClubNavBadge() {
  const t = useTranslations('Appearance')
  const { teamTheme, setTeamTheme } = useTheme()
  if (!teamTheme) return null

  return (
    <div className="flex shrink-0 items-center gap-1 max-[360px]:gap-0">
      {teamTheme.teamId && (
        <Link href={`/teams/${teamTheme.teamId}`} aria-label={teamTheme.name} title={teamTheme.name}
          className="grid size-9 shrink-0 place-items-center rounded-sm border border-primary/35 bg-card transition-colors hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-[360px]:w-8">
          <TeamCrest team={teamTheme} size={24} />
        </Link>
      )}
      <Button type="button" variant="ghost" size="icon" className="size-9 text-muted-foreground max-[360px]:w-8"
        title={t('reset')} aria-label={t('reset')} onClick={() => setTeamTheme(null)}>
        <RotateCcw className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}
