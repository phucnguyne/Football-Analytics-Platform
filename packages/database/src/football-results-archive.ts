import { hasMatchStats, matchFixture, type CoverageFixture, type MatchStatValues, type StatPair } from './match-coverage'

const divisions: Record<string, string> = {
  'premier league': 'E0', championship: 'E1', 'la liga': 'SP1', 'primera division': 'SP1',
  'serie a': 'I1', bundesliga: 'D1', '1. bundesliga': 'D1', 'ligue 1': 'F1',
  'primeira liga': 'P1', 'primera liga': 'P1', eredivisie: 'N1',
}

export function archiveDivision(leagueName: string) {
  return divisions[leagueName.trim().toLowerCase()]
}

export function archiveUrl(seasonYear: number, division: string) {
  const season = `${String(seasonYear).slice(-2)}${String(seasonYear + 1).slice(-2)}`
  return `https://football-data.co.uk/mmz4281/${season}/${division}.csv`
}

function parseCsvRow(line: string) {
  const fields: string[] = []
  let field = ''
  let quoted = false
  for (let index = 0; index < line.length; index++) {
    const character = line[index]
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        field += '"'
        index++
      } else {
        quoted = !quoted
      }
    } else if (character === ',' && !quoted) {
      fields.push(field.trim())
      field = ''
    } else {
      field += character
    }
  }
  fields.push(field.trim())
  return fields
}

function parseNumber(value: string | undefined): number | null {
  const n = value?.trim() ? Number(value) : NaN
  return Number.isInteger(n) && n >= 0 ? n : null
}

function parseArchiveDate(date: string, time: string | undefined): string | null {
  const match = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (!match) return null
  const [day, month, yearPart] = match.slice(1).map(Number)
  const year = match[3].length === 2 ? (yearPart >= 90 ? 1900 : 2000) + yearPart : yearPart
  const [hours, minutes] = (time || '15:00').split(':').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day, hours, minutes))
  return Number.isNaN(parsed.getTime()) || parsed.getUTCDate() !== day ? null : parsed.toISOString()
}

export type ArchiveResult = {
  rowIndex: number
  date: string
  home: string
  away: string
  score: StatPair
  halfTime: StatPair
  result?: string
  statistics?: MatchStatValues
}

export function verifiedArchiveStatistics(fixture: CoverageFixture, results: ArchiveResult[]) {
  if (!fixture.score) return
  const matches = results.filter((result) => result.statistics && matchFixture(fixture, result, false))
  if (matches.length === 1) return matches[0].statistics
}

export function parseFootballResultsCsv(csv: string): ArchiveResult[] {
  const [header, ...lines] = csv.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (!header) return []
  const columns = new Map(parseCsvRow(header).map((name, index) => [name, index]))
  return lines.flatMap((line, rowIndex) => {
    if (!line.trim()) return []
    const row = parseCsvRow(line)
    const value = (name: string) => row[columns.get(name) ?? -1]
    const date = parseArchiveDate(value('Date') ?? '', value('Time'))
    const home = value('HomeTeam')
    const away = value('AwayTeam')
    if (!date || !home || !away) return []
    const pair = (home: string, away: string) => ({ home: parseNumber(value(home)), away: parseNumber(value(away)) })
    const score = pair('FTHG', 'FTAG')
    const statistics = {
      shots: pair('HS', 'AS'), shotsOnTarget: pair('HST', 'AST'),
      corners: pair('HC', 'AC'), fouls: pair('HF', 'AF'),
      yellowCards: pair('HY', 'AY'), redCards: pair('HR', 'AR'),
    }
    return [{
      rowIndex, date, home, away, score, halfTime: pair('HTHG', 'HTAG'), result: value('FTR'),
      statistics: score.home != null && score.away != null && hasMatchStats(statistics) ? statistics : undefined,
    }]
  })
}
