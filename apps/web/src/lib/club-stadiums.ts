import { apiFootballStadium, clubColorInk, teamAccents, type ClubStadium, type TeamTheme } from './team-theme'
import stadiumPhotography from './club-stadium-photography.json'

export const appearanceKey = 'football-analytics-theme'
export const clubAppearanceKey = `${appearanceKey}-team`

type StadiumCredit = {
  author: string
  source: string
  license?: { name: string; url: string }
}

type ClubBrand = {
  id: string
  names: string[]
  accent: TeamTheme['accent']
  solid?: string
  crestExtension?: 'svg'
  stadium: keyof typeof stadiumPhotography
}

type ClubBrandWithPhoto = Omit<ClubBrand, 'stadium'> & {
  stadium: ClubStadium & { credit: StadiumCredit; position?: string; archiveYear?: number }
}

const clubs: ClubBrand[] = [
  { id: '1044', names: ['AFC Bournemouth', 'Bournemouth', 'Bournemouth AFC'], accent: 'red', stadium: 'vitality' },
  { id: '57', names: ['Arsenal FC', 'Arsenal'], accent: 'red', solid: '#db0007', stadium: 'emirates' },
  { id: '58', names: ['Aston Villa FC', 'Aston Villa'], accent: 'claret', stadium: 'villa-park' },
  { id: '402', names: ['Brentford FC', 'Brentford'], accent: 'red', stadium: 'gtech' },
  { id: '397', names: ['Brighton & Hove Albion FC', 'Brighton & Hove Albion', 'Brighton'], accent: 'blue', stadium: 'amex' },
  { id: '328', names: ['Burnley FC', 'Burnley'], accent: 'claret', stadium: 'turf-moor' },
  { id: '61', names: ['Chelsea FC', 'Chelsea'], accent: 'blue', stadium: 'stamford-bridge' },
  { id: '1076', names: ['Coventry City FC', 'Coventry City', 'Coventry'], accent: 'sky', stadium: 'coventry-arena' },
  { id: '354', names: ['Crystal Palace FC', 'Crystal Palace'], accent: 'blue', stadium: 'selhurst' },
  { id: '62', names: ['Everton FC', 'Everton'], accent: 'blue', stadium: 'hill-dickinson' },
  { id: '63', names: ['Fulham FC', 'Fulham'], accent: 'neutral', stadium: 'craven-cottage' },
  { id: '322', names: ['Hull City AFC', 'Hull City FC', 'Hull City', 'Hull'], accent: 'amber', stadium: 'mkm-stadium' },
  { id: '349', names: ['Ipswich Town FC', 'Ipswich Town', 'Ipswich'], accent: 'blue', stadium: 'portman-road' },
  { id: '341', names: ['Leeds United FC', 'Leeds United', 'Leeds'], accent: 'amber', stadium: 'elland-road' },
  { id: '338', names: ['Leicester City FC', 'Leicester City', 'Leicester'], accent: 'blue', stadium: 'king-power' },
  { id: '64', names: ['Liverpool FC', 'Liverpool'], accent: 'red', stadium: 'anfield' },
  { id: '65', names: ['Manchester City FC', 'Manchester City', 'Man City'], accent: 'sky', stadium: 'etihad' },
  { id: '66', names: ['Manchester United FC', 'Manchester United', 'Man United'], accent: 'red', solid: '#da291c', stadium: 'old-trafford' },
  { id: '67', names: ['Newcastle United FC', 'Newcastle United', 'Newcastle'], accent: 'neutral', stadium: 'st-james-park' },
  { id: '351', names: ['Nottingham Forest FC', 'Nottingham Forest', 'Nottingham'], accent: 'red', stadium: 'city-ground' },
  { id: '340', names: ['Southampton FC', 'Southampton'], accent: 'red', stadium: 'st-marys' },
  { id: '71', names: ['Sunderland AFC', 'Sunderland'], accent: 'red', stadium: 'stadium-of-light' },
  { id: '73', names: ['Tottenham Hotspur FC', 'Tottenham Hotspur', 'Tottenham', 'Spurs'], accent: 'navy', stadium: 'tottenham' },
  { id: '563', names: ['West Ham United FC', 'West Ham United', 'West Ham'], accent: 'claret', stadium: 'london-stadium' },
  { id: '76', names: ['Wolverhampton Wanderers FC', 'Wolverhampton Wanderers', 'Wolves'], accent: 'amber', stadium: 'molineux' },

  { id: '86', names: ['Real Madrid CF', 'Real Madrid'], accent: 'neutral', stadium: 'bernabeu' },
  { id: '81', names: ['FC Barcelona', 'Barcelona', 'Barça'], accent: 'claret', crestExtension: 'svg', stadium: 'camp-nou' },
  { id: '78', names: ['Club Atlético de Madrid', 'Atlético Madrid', 'Atlético de Madrid', 'Atletico Madrid'], accent: 'red', crestExtension: 'svg', stadium: 'metropolitano' },
  { id: '77', names: ['Athletic Club', 'Athletic Bilbao', 'Athletic Club Bilbao'], accent: 'red', stadium: 'san-mames' },

  { id: '524', names: ['Paris Saint-Germain FC', 'Paris Saint-Germain', 'Paris Saint Germain', 'PSG'], accent: 'navy', stadium: 'parc-des-princes' },
  { id: '516', names: ['Olympique de Marseille', 'Olympique Marseille', 'Marseille'], accent: 'sky', stadium: 'velodrome' },

  { id: '5', names: ['FC Bayern München', 'Bayern München', 'Bayern Munich'], accent: 'red', stadium: 'allianz-arena' },
  { id: '4', names: ['Borussia Dortmund', 'Dortmund', 'BVB'], accent: 'amber', stadium: 'signal-iduna' },
  { id: '3', names: ['Bayer 04 Leverkusen', 'Bayer Leverkusen', 'Leverkusen'], accent: 'red', stadium: 'bayarena' },

  { id: '98', names: ['AC Milan', 'Milan'], accent: 'red', stadium: 'san-siro' },
  { id: '108', names: ['FC Internazionale Milano', 'Internazionale', 'Inter Milan', 'Inter'], accent: 'blue', stadium: 'san-siro' },
  { id: '109', names: ['Juventus FC', 'Juventus'], accent: 'neutral', stadium: 'juventus-stadium' },
  { id: '100', names: ['AS Roma', 'Roma'], accent: 'claret', stadium: 'olimpico' },
  { id: '110', names: ['SS Lazio', 'S.S. Lazio', 'Lazio'], accent: 'sky', stadium: 'olimpico' },
  { id: '113', names: ['SSC Napoli', 'Napoli'], accent: 'sky', stadium: 'maradona' },

  { id: '1903', names: ['Sport Lisboa e Benfica', 'SL Benfica', 'Benfica'], accent: 'red', stadium: 'estadio-da-luz' },
  { id: '503', names: ['FC Porto', 'Porto'], accent: 'blue', stadium: 'dragao' },
  { id: '498', names: ['Sporting Clube de Portugal', 'Sporting CP', 'Sporting Lisbon'], accent: 'green', stadium: 'alvalade' },

  { id: '678', names: ['AFC Ajax', 'Ajax', 'Ajax Amsterdam'], accent: 'red', stadium: 'johan-cruijff' },
  { id: '675', names: ['Feyenoord Rotterdam', 'Feyenoord'], accent: 'red', stadium: 'de-kuip' },
  { id: '674', names: ['PSV', 'PSV Eindhoven'], accent: 'red', stadium: 'philips' },
]

export function getClubBrand(teamId: string | undefined, name: string): ClubBrandWithPhoto | undefined {
  const club = clubs.find((candidate) => candidate.id === teamId)
    ?? clubs.find((candidate) => candidate.names.includes(name))
  if (club) return { ...club, stadium: stadiumPhotography[club.stadium] }
}

export function parseTeamTheme(value?: string | null): TeamTheme | null {
  try {
    const saved = JSON.parse(value ?? 'null') as Partial<TeamTheme> | null
    if (typeof saved?.name !== 'string' || typeof saved.accent !== 'string' || !Object.hasOwn(teamAccents, saved.accent)) {
      return null
    }

    const id = typeof saved.teamId === 'string' && /^\d+$/.test(saved.teamId) ? saved.teamId : undefined
    const club = getClubBrand(id, saved.name)
    return {
      name: saved.name,
      accent: club?.accent ?? saved.accent,
      teamId: id ?? club?.id,
      crest: typeof saved.crest === 'string' && /^https:\/\/[^\s]+$/.test(saved.crest)
        ? saved.crest
        : club ? `https://crests.football-data.org/${club.id}.${club.crestExtension ?? 'png'}` : undefined,
      stadium: apiFootballStadium(saved.stadium),
    }
  } catch {
    return null
  }
}

export function clubThemeColors(team: TeamTheme, mode: 'light' | 'dark') {
  const palette = teamAccents[team.accent]
  const text = palette[mode]
  const dark = mode === 'dark'
  const solid = dark && 'darkSolid' in palette
    ? palette.darkSolid
    : getClubBrand(team.teamId, team.name)?.solid ?? palette.solid
  return {
    '--color-primary': text,
    '--color-ring': text,
    '--color-primary-foreground': dark ? '#0b1220' : '#ffffff',
    '--color-action': solid,
    '--color-action-foreground': clubColorInk(solid),
    '--club-surface': dark ? ('surface' in palette ? palette.surface : text) : solid,
  }
}
