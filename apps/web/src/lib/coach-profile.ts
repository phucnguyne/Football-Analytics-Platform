import { normalizePlayerSearchName } from '@/lib/search'
import type { FootballDataCoach } from '@/types/football-data'

type CoachDetails = Pick<FootballDataCoach, 'photo' | 'career'>

// Football-data.org identifies the current coach. The dated roles come from
// the league and club, and the photo was matched to API-Football coach 7248.
const arteta: CoachDetails = {
  photo: 'https://media.api-sports.io/football/coachs/7248.png',
  career: [
    {
      teamId: 57, name: 'Arsenal', role: 'head-coach', from: '2019-12-20',
      source: { name: 'Premier League', url: 'https://www.premierleague.com/en/news/4374003' },
    },
    {
      teamId: 65, name: 'Manchester City', role: 'assistant-coach', from: '2016-07', to: '2019-12-20',
      source: { name: 'Manchester City', url: 'https://www.mancity.com/news/first-team/first-team-news/2019/december/mikel-arteta-arsenal-man-city' },
    },
  ],
}

export function completeCoachProfile(teamId: number, coach?: FootballDataCoach | null, provider?: CoachDetails): FootballDataCoach | null {
  if (!coach?.name?.trim() || !Number.isSafeInteger(coach.id) || coach.id <= 0) return null
  const verified = teamId === 57 && coach.id === 179744 && coach.dateOfBirth === '1982-03-26' &&
    normalizePlayerSearchName(coach.name) === 'mikel arteta' ? arteta : undefined
  return {
    ...coach,
    photo: provider?.photo ?? verified?.photo ?? coach.photo,
    career: verified?.career ?? (provider?.career?.length ? provider.career : coach.career),
  }
}
