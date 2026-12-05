import type { ClubStadium } from './stadium-image'
import stadiumPhotography from './club-stadium-photography.json'

type StadiumCredit = {
  author: string
  source: string
  license?: { name: string; url: string }
}

type ClubBrand = {
  id: string
  names: string[]
  stadium: keyof typeof stadiumPhotography
}

type ClubBrandWithPhoto = Omit<ClubBrand, 'stadium'> & {
  stadium: ClubStadium & { credit: StadiumCredit; position?: string; archiveYear?: number }
}

const clubs: ClubBrand[] = [
  { id: '1044', names: ['AFC Bournemouth', 'Bournemouth', 'Bournemouth AFC'], stadium: 'vitality' },
  { id: '57', names: ['Arsenal FC', 'Arsenal'], stadium: 'emirates' },
  { id: '58', names: ['Aston Villa FC', 'Aston Villa'], stadium: 'villa-park' },
  { id: '402', names: ['Brentford FC', 'Brentford'], stadium: 'gtech' },
  { id: '397', names: ['Brighton & Hove Albion FC', 'Brighton & Hove Albion', 'Brighton'], stadium: 'amex' },
  { id: '328', names: ['Burnley FC', 'Burnley'], stadium: 'turf-moor' },
  { id: '61', names: ['Chelsea FC', 'Chelsea'], stadium: 'stamford-bridge' },
  { id: '1076', names: ['Coventry City FC', 'Coventry City', 'Coventry'], stadium: 'coventry-arena' },
  { id: '354', names: ['Crystal Palace FC', 'Crystal Palace'], stadium: 'selhurst' },
  { id: '62', names: ['Everton FC', 'Everton'], stadium: 'hill-dickinson' },
  { id: '63', names: ['Fulham FC', 'Fulham'], stadium: 'craven-cottage' },
  { id: '322', names: ['Hull City AFC', 'Hull City FC', 'Hull City', 'Hull'], stadium: 'mkm-stadium' },
  { id: '349', names: ['Ipswich Town FC', 'Ipswich Town', 'Ipswich'], stadium: 'portman-road' },
  { id: '341', names: ['Leeds United FC', 'Leeds United', 'Leeds'], stadium: 'elland-road' },
  { id: '338', names: ['Leicester City FC', 'Leicester City', 'Leicester'], stadium: 'king-power' },
  { id: '64', names: ['Liverpool FC', 'Liverpool'], stadium: 'anfield' },
  { id: '65', names: ['Manchester City FC', 'Manchester City', 'Man City'], stadium: 'etihad' },
  { id: '66', names: ['Manchester United FC', 'Manchester United', 'Man United'], stadium: 'old-trafford' },
  { id: '67', names: ['Newcastle United FC', 'Newcastle United', 'Newcastle'], stadium: 'st-james-park' },
  { id: '351', names: ['Nottingham Forest FC', 'Nottingham Forest', 'Nottingham'], stadium: 'city-ground' },
  { id: '340', names: ['Southampton FC', 'Southampton'], stadium: 'st-marys' },
  { id: '71', names: ['Sunderland AFC', 'Sunderland'], stadium: 'stadium-of-light' },
  { id: '73', names: ['Tottenham Hotspur FC', 'Tottenham Hotspur', 'Tottenham', 'Spurs'], stadium: 'tottenham' },
  { id: '563', names: ['West Ham United FC', 'West Ham United', 'West Ham'], stadium: 'london-stadium' },
  { id: '76', names: ['Wolverhampton Wanderers FC', 'Wolverhampton Wanderers', 'Wolves'], stadium: 'molineux' },

  { id: '86', names: ['Real Madrid CF', 'Real Madrid'], stadium: 'bernabeu' },
  { id: '81', names: ['FC Barcelona', 'Barcelona', 'Barça'], stadium: 'camp-nou' },
  { id: '78', names: ['Club Atlético de Madrid', 'Atlético Madrid', 'Atlético de Madrid', 'Atletico Madrid'], stadium: 'metropolitano' },
  { id: '77', names: ['Athletic Club', 'Athletic Bilbao', 'Athletic Club Bilbao'], stadium: 'san-mames' },

  { id: '524', names: ['Paris Saint-Germain FC', 'Paris Saint-Germain', 'Paris Saint Germain', 'PSG'], stadium: 'parc-des-princes' },
  { id: '516', names: ['Olympique de Marseille', 'Olympique Marseille', 'Marseille'], stadium: 'velodrome' },

  { id: '5', names: ['FC Bayern München', 'Bayern München', 'Bayern Munich'], stadium: 'allianz-arena' },
  { id: '4', names: ['Borussia Dortmund', 'Dortmund', 'BVB'], stadium: 'signal-iduna' },
  { id: '3', names: ['Bayer 04 Leverkusen', 'Bayer Leverkusen', 'Leverkusen'], stadium: 'bayarena' },

  { id: '98', names: ['AC Milan', 'Milan'], stadium: 'san-siro' },
  { id: '108', names: ['FC Internazionale Milano', 'Internazionale', 'Inter Milan', 'Inter'], stadium: 'san-siro' },
  { id: '109', names: ['Juventus FC', 'Juventus'], stadium: 'juventus-stadium' },
  { id: '100', names: ['AS Roma', 'Roma'], stadium: 'olimpico' },
  { id: '110', names: ['SS Lazio', 'S.S. Lazio', 'Lazio'], stadium: 'olimpico' },
  { id: '113', names: ['SSC Napoli', 'Napoli'], stadium: 'maradona' },

  { id: '1903', names: ['Sport Lisboa e Benfica', 'SL Benfica', 'Benfica'], stadium: 'estadio-da-luz' },
  { id: '503', names: ['FC Porto', 'Porto'], stadium: 'dragao' },
  { id: '498', names: ['Sporting Clube de Portugal', 'Sporting CP', 'Sporting Lisbon'], stadium: 'alvalade' },

  { id: '678', names: ['AFC Ajax', 'Ajax', 'Ajax Amsterdam'], stadium: 'johan-cruijff' },
  { id: '675', names: ['Feyenoord Rotterdam', 'Feyenoord'], stadium: 'de-kuip' },
  { id: '674', names: ['PSV', 'PSV Eindhoven'], stadium: 'philips' },
]

export function getClubBrand(teamId: string | undefined, name: string): ClubBrandWithPhoto | undefined {
  const club = clubs.find((candidate) => candidate.id === teamId)
    ?? clubs.find((candidate) => candidate.names.includes(name))
  if (club) return { ...club, stadium: stadiumPhotography[club.stadium] }
}
