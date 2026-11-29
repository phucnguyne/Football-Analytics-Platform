export const competitions = [
  { code: 'PL', id: 2021, name: 'Premier League', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { code: 'BL1', id: 2002, name: 'Bundesliga', flag: '🇩🇪' },
  { code: 'SA', id: 2019, name: 'Serie A', flag: '🇮🇹' },
  { code: 'PD', id: 2014, name: 'La Liga', flag: '🇪🇸' },
  { code: 'FL1', id: 2015, name: 'Ligue 1', flag: '🇫🇷' },
  { code: 'PPL', id: 2017, name: 'Primeira Liga', flag: '🇵🇹' },
  { code: 'ELC', id: 2016, name: 'Championship', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { code: 'DED', id: 2003, name: 'Eredivisie', flag: '🇳🇱' },
  { code: 'CL', id: 2001, name: 'Champions League', flag: '🇪🇺' },
  { code: 'WC', id: 2000, name: 'FIFA World Cup', flag: '🌍' },
]

export const defaultCompetition = competitions[0]

export function getCompetition(code: string | null) {
  return competitions.find((competition) => competition.code === code?.toUpperCase())
}

export function getCompetitionLeagueId(code: string): number | undefined {
  return getCompetition(code)?.id
}

export function parseSeasonIdentifier(value: string | null): number | undefined {
  if (!value) return undefined
  const season = Number(value)
  return Number.isInteger(season) && season > 0 ? season : undefined
}

export function getSeasonFilter(season: number | undefined) {
  if (season === undefined) return { isCurrent: true }
  return season >= 1800 ? { year: season } : { id: season }
}

export function getExternalSeasonQuery(seasonYear: number | undefined): string {
  return seasonYear ? `?season=${encodeURIComponent(seasonYear)}` : ''
}
