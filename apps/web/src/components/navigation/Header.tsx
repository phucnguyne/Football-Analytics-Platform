import { BrandLink } from './BrandLink'
import { ClubNavBadge } from './ClubNavBadge'
import { GlobalSearch } from './GlobalSearch'
import { Navigation } from './Navigation'
import { PwaInstall } from './PwaInstall'
import { LanguageSwitch } from './LanguageSwitch'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Container } from '@/components/ui/grid'
import { HeaderAccount } from './HeaderAccount'

export function Header() {
  return (
    <header className="site-header sticky top-0 z-40 w-full border-b bg-background/95 backdrop-blur-xl">
      <Container size="2xl" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-4 lg:gap-x-6">
        <div className="flex h-[3.75rem] items-center gap-2 sm:gap-3">
          <BrandLink />
          <ClubNavBadge />
        </div>
        <Navigation />
        <div className="col-start-2 row-start-1 flex items-center gap-1 max-[360px]:gap-0 md:col-start-3">
          <GlobalSearch />
          <PwaInstall />
          <LanguageSwitch />
          <ThemeToggle />
          <HeaderAccount />
        </div>
      </Container>
      <div data-scroll-progress className="site-scroll-progress" aria-hidden="true" />
    </header>
  )
}
