'use client'

import { useTranslations } from 'next-intl'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getClubBrand } from '@/lib/club-stadiums'
import { apiFootballStadium, pickTeamAccent, teamAccents } from '@/lib/team-theme'
import { useTheme } from '@/providers/ThemeProvider'
import type { Team } from '@/types/TypesBarrel'

export function TeamThemeButton({ team }: { team: Pick<Team, 'id' | 'name' | 'crest' | 'clubColors' | 'homeStadium'> }) {
  const t = useTranslations('Appearance')
  const { teamTheme, setTeamTheme, resolvedTheme } = useTheme()
  const active = teamTheme?.teamId === team.id
  const club = getClubBrand(team.id, team.name)
  const accent = club?.accent ?? pickTeamAccent(team.clubColors)
  const selection = accent ? {
    teamId: team.id, name: team.name, accent, crest: team.crest,
    stadium: apiFootballStadium(team.homeStadium),
  } : null
  if (!selection && !active) return null

  return (
    <Button type="button" variant="outline" className="gap-2" onClick={() => setTeamTheme(active ? null : selection)}>
      {active ? <RotateCcw className="size-4" aria-hidden="true" /> : accent && (
        <span className="size-3 rounded-full border" style={{ backgroundColor: teamAccents[accent][resolvedTheme] }} aria-hidden="true" />
      )}
      {t(active ? 'reset' : 'useClub')}
    </Button>
  )
}
