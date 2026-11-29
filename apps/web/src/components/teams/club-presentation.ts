const clubs = new Map<string, { code: string; color: string }>([
  ['Arsenal FC', { code: 'ARS', color: '#DB0007' }],
  ['Liverpool FC', { code: 'LIV', color: '#C8102E' }],
  ['Manchester City FC', { code: 'MCI', color: '#6CABDD' }],
  ['Chelsea FC', { code: 'CHE', color: '#034694' }],
  ['Tottenham Hotspur FC', { code: 'TOT', color: '#132257' }],
  ['Manchester United FC', { code: 'MUN', color: '#DA291C' }],
  ['Newcastle United FC', { code: 'NEW', color: '#241F20' }],
  ['Aston Villa FC', { code: 'AVL', color: '#670E36' }],
  ['Brighton & Hove Albion FC', { code: 'BHA', color: '#0057B8' }],
  ['Brentford FC', { code: 'BRE', color: '#E30613' }],
  ['Fulham FC', { code: 'FUL', color: '#F5F5F5' }],
  ['Crystal Palace FC', { code: 'CRY', color: '#1B458F' }],
  ['Everton FC', { code: 'EVE', color: '#003399' }],
  ['West Ham United FC', { code: 'WHU', color: '#7A263A' }],
  ['AFC Bournemouth', { code: 'BOU', color: '#B50E12' }],
  ['Nottingham Forest FC', { code: 'NFO', color: '#DD0000' }],
  ['Leeds United FC', { code: 'LEE', color: '#FFCD00' }],
  ['Sunderland AFC', { code: 'SUN', color: '#EB172B' }],
  ['Ipswich Town FC', { code: 'IPS', color: '#3A64A3' }],
  ['Coventry City FC', { code: 'COV', color: '#59CBE8' }],
])

export function clubPresentation(name: string, shortName?: string) {
  return clubs.get(name) ?? {
    code: (shortName || name).slice(0, 3).toUpperCase(),
    color: 'var(--info)',
  }
}
