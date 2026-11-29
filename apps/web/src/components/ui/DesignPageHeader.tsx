import type { ReactNode } from 'react'
import { Container } from './grid'

export function DesignPageHeader({ title, kicker, description, actions, children }: {
  title: ReactNode
  kicker?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="border-b border-design-line bg-[linear-gradient(180deg,var(--panel)_0%,transparent_100%)]">
      <Container className="pt-8 pb-6 md:pt-12 md:pb-8">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            {kicker && <div className="mb-3 flex flex-wrap items-center gap-2">{kicker}</div>}
            <h1 className="text-3xl leading-[.95] font-black tracking-[-.02em] uppercase italic sm:text-4xl md:text-5xl">{title}</h1>
            {description && <p className="mt-3 max-w-2xl text-sm text-design-mute md:text-base">{description}</p>}
          </div>
          {actions}
        </div>
        {children}
      </Container>
    </div>
  )
}
