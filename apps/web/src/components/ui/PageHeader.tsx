import type { ReactNode } from 'react'
import { Container } from './grid'

export function PageHeader({ title, eyebrow, description, actions, children }: {
  title: ReactNode
  eyebrow?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div data-no-reveal className="page-hero">
      <Container size="2xl" className="pt-7 pb-6 sm:pt-10 sm:pb-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            {eyebrow && <p className="broadcast-label mb-3 flex items-center gap-2 text-primary">{eyebrow}</p>}
            <h1 className="broadcast-title">{title}</h1>
            {description && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">{description}</p>}
          </div>
          {actions && <div className="min-w-0 shrink-0">{actions}</div>}
        </div>
        {children}
      </Container>
    </div>
  )
}
