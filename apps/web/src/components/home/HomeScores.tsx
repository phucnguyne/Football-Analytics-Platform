'use client'

import { useMemo } from 'react'
import { useNow } from 'next-intl'
import { useMatchLive } from '@/hooks/useMatchLive'
import { useMatches } from '@/hooks/useMatches'
import { defaultCompetition } from '@/lib/competition-seasons'
import { getUpcomingFixtures } from '@/lib/match-schedule'
import { designMatchFromFixture, designMatchFromLive, isDesignMatchLive } from './DesignScoreCard'

export function useHomeScores() {
  const liveSnapshot = useMatchLive()
  const { data, isPlaceholderData } = useMatches(defaultCompetition.code)
  const now = useNow({ updateInterval: 60_000 }).getTime()
  const schedule = useMemo(() => {
    const matches = isPlaceholderData ? [] : data ?? []
    const upcoming = getUpcomingFixtures(matches, now)
    return {
      upcoming: upcoming.slice(0, 3).map(designMatchFromFixture),
      summary: matches.length ? {
        clubs: new Set(matches.flatMap(({ homeTeam, awayTeam }) => [homeTeam.id, awayTeam.id])).size,
        completed: matches.filter((match) => match.status === 'FINISHED' &&
          match.score?.homeTeamGoals != null && match.score.awayTeamGoals != null).length,
        scheduled: upcoming.length,
      } : null,
    }
  }, [data, isPlaceholderData, now])
  const live = liveSnapshot.liveMatchesArray.map(designMatchFromLive).filter(isDesignMatchLive)
  return { ...liveSnapshot, ...schedule, live }
}
