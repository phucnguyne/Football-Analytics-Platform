import { ArrowRight } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import Link from 'next/link'
import stadium from '@/assets/brand/stadium.webp'
import { Button } from '@/components/ui/button'
import { Container } from '@/components/ui/grid'

const shortcuts = [
  { href: '/matches/upcoming', label: 'fixtures', description: 'fixturesDescription' },
  { href: '/standings', label: 'standings', description: 'standingsDescription' },
  { href: '/players/compare', label: 'compare', description: 'compareDescription' },
] as const

export default function Home() {
  const t = useTranslations('Home')

  return (
    <>
      <section aria-labelledby="home-title" className="relative isolate overflow-hidden bg-[#0b1220] text-white">
        <Image
          src={stadium}
          alt=""
          fill
          preload
          unoptimized
          className="-z-20 object-cover object-[58%_38%] md:object-[center_60%]"
        />
        <div className="home-hero-shade pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <Container size="2xl" className="flex min-h-[26rem] items-end pt-24 pb-8 sm:min-h-[29rem] sm:pb-10 md:min-h-[30rem] md:items-center md:py-16">
          <div className="min-w-0 max-w-2xl">
            <h1 id="home-title" className="text-[clamp(2.6rem,10.6vw,3.5rem)] font-extrabold leading-[1.02] tracking-[-0.055em] sm:text-[clamp(3.25rem,6.2vw,5rem)]">
              {t('title')}{' '}
              <span className="block text-green-300">{t('titleAccent')}</span>
            </h1>
            <p className="mt-4 max-w-[41ch] text-base leading-relaxed text-slate-200 sm:mt-5 sm:text-lg">
              {t('description')}
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5 sm:mt-7">
              <Button asChild className="h-11 gap-2 bg-[#22c55e] px-4 font-semibold text-[#07170f] hover:bg-green-400 focus-visible:ring-green-300 focus-visible:ring-offset-[#0b1220]">
                <Link href="/matches">{t('browseMatches')}<ArrowRight className="size-4" aria-hidden="true" /></Link>
              </Button>
              <Button asChild variant="outline" className="h-11 border-white/40 bg-[#0b1220]/70 px-4 font-semibold text-white hover:bg-white/15 hover:text-white focus-visible:ring-green-300 focus-visible:ring-offset-[#0b1220]">
                <Link href="/live">{t('liveScores')}</Link>
              </Button>
            </div>
          </div>
        </Container>
      </section>

      <section aria-label={t('explore')}>
        <Container size="2xl" className="pt-1 pb-5 sm:pb-7">
          <ul className="grid divide-y border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {shortcuts.map(({ href, label, description }) => (
              <li key={href}>
                <Link href={href} className="group flex min-h-19 items-center justify-between gap-3 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:min-h-24 sm:px-4 lg:px-5">
                  <div>
                    <span className="text-sm font-semibold group-hover:text-primary">{t(label)}</span>
                    <p className="mt-1 text-sm text-muted-foreground">{t(description)}</p>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>
    </>
  )
}
