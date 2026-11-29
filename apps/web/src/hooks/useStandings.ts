import { useQuery } from '@tanstack/react-query'
import { getStandingTables } from '@/lib/api'

export function useStandingTables(leagueId: string, seasonId?: string) {
  return useQuery({
    queryKey: ['standings', leagueId, seasonId ?? 'current'],
    queryFn: () => getStandingTables(leagueId, seasonId),
    enabled: !!leagueId,
    staleTime: 5 * 60 * 1000,
  })
}

export function useStandings(leagueId: string, seasonId?: string) {
  const query = useStandingTables(leagueId, seasonId)
  return { ...query, data: query.data?.[0]?.rows }
}
