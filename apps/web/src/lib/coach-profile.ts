import { normalizePlayerSearchName } from '@/lib/search'
import type { FootballDataCoach } from '@/types/football-data'

type CoachDetails = Pick<FootballDataCoach, 'photo' | 'career'>

export type ProviderCoach = FootballDataCoach & { currentSince?: string }

// The dated roles come from the league and club, and the photo was matched
// to API-Football coach 7248.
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

const unitedAppointment: FootballDataCoach = {
  id: 'manutd-pochettino',
  name: 'Mauricio Pochettino',
  nationality: 'Argentina',
  contract: { start: '2026-11-18' },
  career: [{
    teamId: 66,
    name: 'Manchester United',
    role: 'head-coach',
    from: '2026-11-18',
    source: { name: 'Manchester United', url: 'https://www.manutd.com/en/news/mauricio-pochettino-agrees-to-become-united-head-coach' },
  }],
}

function sameCoach(first: FootballDataCoach, second: FootballDataCoach) {
  return normalizePlayerSearchName(first.name) === normalizePlayerSearchName(second.name) &&
    (!first.dateOfBirth || !second.dateOfBirth || first.dateOfBirth === second.dateOfBirth)
}

export function readCoachProfile(value: unknown): FootballDataCoach | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const coach = value as FootballDataCoach
  const validId = typeof coach.id === 'number' ? Number.isSafeInteger(coach.id) && coach.id > 0
    : typeof coach.id === 'string' && /^(?:api-football-\d+|manutd-pochettino)$/.test(coach.id)
  return validId && typeof coach.name === 'string' && coach.name.trim() ? coach : null
}

export function appointmentStart(coach?: FootballDataCoach | null) {
  const start = coach?.contract?.start
  return typeof start === 'string' && /^\d{4}-\d{2}(?:-\d{2})?$/.test(start) ? start : ''
}

export function completeCoachProfile(teamId: number, coach?: FootballDataCoach | null, provider?: ProviderCoach, previous?: FootballDataCoach | null): FootballDataCoach | null {
  let selected = coach?.name?.trim() && typeof coach.id === 'number' && Number.isSafeInteger(coach.id) && coach.id > 0
    ? coach : null

  // The club confirmed the appointment after Football-data's previous coach.
  // Let a later verified appointment supersede this dated correction.
  if (teamId === 66 && (!selected || ['michael carrick', 'm carrick', 'carrick'].includes(normalizePlayerSearchName(selected.name)))) {
    selected = unitedAppointment
  }
  if (previous && (!selected || (!sameCoach(previous, selected) && appointmentStart(previous) &&
    appointmentStart(previous) >= appointmentStart(selected)))) {
    selected = previous
  }
  const since = [appointmentStart(selected), teamId === 66 ? appointmentStart(unitedAppointment) : ''].sort().at(-1)
  if (provider?.currentSince && (!selected || (!sameCoach(selected, provider) && (!since || provider.currentSince > since)))) {
    selected = { ...provider, contract: { start: provider.currentSince } }
  }
  if (!selected) return null

  const verified = teamId === 57 && selected.id === 179744 && selected.dateOfBirth === '1982-03-26' &&
    normalizePlayerSearchName(selected.name) === 'mikel arteta' ? arteta : undefined
  const knownAppointment = teamId === 66 && sameCoach(selected, unitedAppointment) ? unitedAppointment : undefined
  const details = provider && sameCoach(selected, provider) ? provider : undefined
  const saved = previous && sameCoach(selected, previous) ? previous : undefined
  const recordedCareer = details?.career?.length ? details.career : selected.career ?? saved?.career
  const career = knownAppointment?.career ? [
    ...knownAppointment.career,
    ...(recordedCareer ?? []).filter((entry) =>
      normalizePlayerSearchName(entry.name) !== 'manchester united' || (!!entry.to && entry.from !== knownAppointment.contract?.start),
    ),
  ] : recordedCareer
  return {
    ...selected,
    contract: appointmentStart(selected) ? selected.contract
      : details?.currentSince ? { ...selected.contract, start: details.currentSince } : saved?.contract ?? selected.contract,
    dateOfBirth: selected.dateOfBirth ?? details?.dateOfBirth ?? saved?.dateOfBirth,
    nationality: selected.nationality ?? details?.nationality ?? saved?.nationality,
    photo: details?.photo ?? verified?.photo ?? selected.photo ?? saved?.photo,
    career: verified?.career ?? career,
  }
}
