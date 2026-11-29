'use client'

import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { DesignSelect } from '@/components/ui/DesignSelect'

interface SeasonOption {
  id: number
  year: number
  isCurrent: boolean
}

interface Props {
  competition: string
  value: string
  onChange: (value: string) => void
  design?: boolean
}

export function SeasonSelector({ competition, value, onChange, design }: Props) {
  const t = useTranslations('Common')
  const { data, isLoading } = useQuery<{ seasons: SeasonOption[] }>({
    queryKey: ['competition-seasons', competition],
    queryFn: async () => {
      const response = await fetch(`/api/competitions/${competition}/seasons`)
      if (!response.ok) throw new Error('Failed to load seasons')
      return response.json()
    },
    staleTime: 6 * 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  })

  const current = data?.seasons.find((season) => season.isCurrent)
  const seasonLabel = (year: number) => competition === 'WC' ? year : `${year}/${String(year + 1).slice(-2)}`
  const options = (
    <>
      <option value="">{design && current ? `${seasonLabel(current.year)} · ${t('current')}` : t('currentSeason')}</option>
      {(data?.seasons ?? []).filter((season) => !design || !season.isCurrent || value === String(season.id)).map((season) => (
        <option key={season.id} value={season.id}>
          {seasonLabel(season.year)}
          {season.isCurrent ? design ? ` · ${t('current')}` : ` (${t('current')})` : ''}
        </option>
      ))}
    </>
  )
  const props = { value, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => onChange(event.target.value),
    disabled: isLoading || !data?.seasons.length, 'aria-label': t('allSeasons') }

  return design ? (
    <DesignSelect label={t('season')} className="w-full sm:w-40" {...props}>{options}</DesignSelect>
  ) : (
    <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-44"
      {...props}>{options}</select>
  )
}
