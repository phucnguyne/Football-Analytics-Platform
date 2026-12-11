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
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeZone: 'UTC' })

  return (
    <Container size="2xl" className="space-y-5 py-10">
      <Link href={`/teams/${teamId}`} className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
        {team && <TeamCrest team={team} size={24} />}{team?.name ?? t('back')}
      </Link>
      {coach ? (
        <>
          <header className="broadcast-panel flex flex-wrap items-center gap-5 p-5">
            <CoachPhoto photo={coach.photo} name={coach.name} size={96} />
            <div>
              <div className="text-sm text-muted-foreground">{t('coach')}</div>
              <h1 className="text-3xl font-bold">{coach.name}</h1>
              {coach.nationality && <p>{coach.nationality}</p>}
              {coach.dateOfBirth && <p>{t('coachBirthDate', { date: date(coach.dateOfBirth) })}</p>}
            </div>
          </header>
          {!!coach.career?.length && <section className="broadcast-panel p-5">
            <h2 className="mb-2 text-lg font-bold">{t('coachCareer')}</h2>
            <ul className="divide-y">
              {coach.career.map(({ name, from, to }) => (
                <li key={`${name}:${from}:${to}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span>{name}</span>
                  {(from || to) && <span className="text-sm text-muted-foreground">{from ? date(from) : '—'} – {to ? date(to) : '—'}</span>}
                </li>
              ))}
            </ul>
          </section>}
        </>
      ) : <p className="text-muted-foreground">{t('noCoach')}</p>}
    </Container>
  )
}
