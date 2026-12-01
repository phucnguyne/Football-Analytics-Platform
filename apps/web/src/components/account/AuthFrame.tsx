import type { ReactNode } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import tunnel from '@/assets/brand/auth-stadium-tunnel.webp'
import { Container } from '@/components/ui/grid'

const highlights = ['liveSignals', 'analysis', 'workspace'] as const

export function AuthFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('AuthHero')

  return (
    <section data-no-reveal className="auth-hero relative isolate grid min-h-[var(--viewport-content-height)] overflow-hidden">
      <Image src={tunnel} alt="" fill preload unoptimized sizes="100vw" data-motion-parallax
        className="-z-20 object-cover object-[88%_45%] lg:object-[65%_45%]" />
      <div className="auth-hero-shade pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <Container className="auth-hero-layout grid items-center lg:grid-cols-[minmax(0,1fr)_minmax(21rem,28rem)]">
        <div className="auth-intro hidden min-w-0 text-foreground lg:block">
          <p className="auth-kicker text-primary">{t('eyebrow')}</p>
          <h2 className="mt-[clamp(.75rem,2.8svh,1.5rem)] text-[length:clamp(2.25rem,min(4.7vw,9.5svh),4.5rem)] leading-none font-black tracking-[-.03em] uppercase italic">
            <span className="block max-w-[13ch]">{t('headline')}</span>
            <span className="home-hero-highlight text-action-foreground [--accent:var(--color-action)]">{t('highlight')}</span>
          </h2>
          <p className="mt-[clamp(.75rem,3.6svh,1.75rem)] max-w-md text-base leading-relaxed text-foreground/75">{t('description')}</p>
          <ul className="mt-[clamp(1rem,5svh,2.5rem)] max-w-md divide-y divide-border border-y border-border text-sm font-bold uppercase">
            {highlights.map((highlight, index) => (
              <li key={highlight} className="flex items-center gap-4 py-[clamp(.5rem,1.83svh,.875rem)]">
                <span className="shrink-0 font-mono text-xs text-primary" aria-hidden="true">/0{index + 1}</span>
                {t(highlight)}
              </li>
            ))}
          </ul>
        </div>
        <div className="mx-auto w-full max-w-md lg:mx-0 lg:justify-self-end">
          {children}
        </div>
      </Container>
    </section>
  )
}
