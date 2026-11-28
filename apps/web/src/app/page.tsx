import { useTranslations } from 'next-intl'
import Image from 'next/image'
import Link from 'next/link'
import { Activity, Scale } from 'lucide-react'
import { HomeAnalytics } from '@/components/home/HomeAnalytics'
import { PlatformOverview } from '@/components/home/PlatformOverview'
import { Container } from '@/components/ui/grid'
import { Button } from '@/components/ui/button'
import stadium from '@/assets/brand/stadium.webp'

export default function Home() {
  const t = useTranslations('Home')
  const nav = useTranslations('Navigation')

  return (
    <Container size="2xl" className="space-y-5 py-7 sm:space-y-6 sm:py-9">
      <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-sm text-muted-foreground sm:text-base">{t('description')}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button asChild variant="outline" className="gap-2">
            <Link href="/players/compare"><Scale className="size-4" aria-hidden="true" />{t('compare')}</Link>
          </Button>
          <Button asChild className="gap-2">
            <Link href="/live"><Activity className="size-4" aria-hidden="true" />{nav('live')}</Link>
          </Button>
        </div>
      </div>

      <HomeAnalytics />
      <PlatformOverview />

      <div className="relative aspect-[4/1] overflow-hidden rounded-lg border bg-muted sm:aspect-[9/1]">
        <Image src={stadium} alt="" fill unoptimized className="object-cover object-[center_62%]" />
      </div>
    </Container>
  )
}
