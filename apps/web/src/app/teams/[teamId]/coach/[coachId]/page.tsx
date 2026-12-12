'use client'

import { use } from 'react'
import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { CoachPhoto } from '@/components/teams/CoachPhoto'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { Container } from '@/components/ui/grid'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useTeam } from '@/hooks/useTeams'

export default function CoachPage({ params }: { params: Promise<{ teamId: string; coachId: string }> }) {
  const { teamId, coachId } = use(params)
  const { data: team, isLoading, isError, refetch } = useTeam(teamId)
  const t = useTranslations('Team')
  const format = useFormatter()

  if (isLoading) return <PageSkeleton variant="detail" />
  if (isError) return <ErrorMessage onRetry={refetch} />
  const coach = team?.coach?.id === coachId ? team.coach : undefined
  const date = (value: string) => {
    const parsed = new Date(value)
    if (!Number.isFinite(parsed.getTime())) return '—'
    return format.dateTime(parsed, {
      year: 'numeric', month: 'short', timeZone: 'UTC',
      ...(value.length > 7 && { day: 'numeric' }),
    })
  }

  return (
    <Container size="2xl" className="space-y-5 py-10">
      <Link href={`/teams/${teamId}`} className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
        {team && <TeamCrest team={team} size={24} />}{team?.name ?? t('back')}
      </Link>
      {coach ? (
        <>
          <header className="broadcast-panel flex flex-wrap items-center gap-5 p-5 sm:gap-8 sm:p-8">
            <CoachPhoto photo={coach.photo} name={coach.name} size={128} />
            <div>
              <div className="text-sm text-muted-foreground">{t('coach')}</div>
              <h1 className="mb-3 text-3xl font-bold sm:text-4xl">{coach.name}</h1>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {coach.nationality && <span>{coach.nationality}</span>}
                {coach.dateOfBirth && <span>{t('coachBirthDate', { date: date(coach.dateOfBirth) })}</span>}
              </div>
            </div>
          </header>
          <section className="broadcast-panel p-5 sm:px-8">
            <h2 className="mb-2 text-lg font-bold">{t('coachCareer')}</h2>
            {coach.career?.length ? (
              <ul className="divide-y">
                {coach.career.map(({ name, from, to, role, teamId: careerTeamId, source }) => (
                  <li key={`${name}:${from}:${to}`} className="flex flex-wrap items-start justify-between gap-2 py-3">
                    <div>
                      {careerTeamId ? <Link href={`/teams/${careerTeamId}`} className="font-semibold hover:underline">{name}</Link>
                        : <span className="font-semibold">{name}</span>}
                      {role && <p className="text-sm text-muted-foreground">{t(role === 'head-coach' ? 'headCoachRole' : 'assistantCoachRole')}</p>}
                    </div>
                    <div className="space-y-1 text-sm text-muted-foreground sm:text-right">
                      {(from || to) && <p>{from ? date(from) : '—'} – {to ? date(to) : String(careerTeamId) === teamId ? t('currentTenure') : '—'}</p>}
                      {source && <a href={source.url} className="underline underline-offset-2">{source.name}</a>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{t('noCoachCareer')}</p>}
          </section>
        </>
      ) : <p className="text-muted-foreground">{t('noCoach')}</p>}
    </Container>
  )
}
