import { BrandLink } from './BrandLink'
import { GlobalSearch } from './GlobalSearch'
import { Navigation } from './Navigation'
import { PwaInstall } from './PwaInstall'
import { LanguageSwitch } from './LanguageSwitch'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Container } from '@/components/ui/grid'

export function Header() {
  return (
    <header className="sticky top-0 z-40 w-full border-b bg-card/95 backdrop-blur">
      <Container size="2xl" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-6">
        <div className="flex h-14 items-center md:h-16"><BrandLink /></div>
        <Navigation />
        <div className="col-start-2 row-start-1 flex items-center gap-1 md:col-start-3">
          <GlobalSearch />
          <PwaInstall />
          <LanguageSwitch />
          <ThemeToggle />
        </div>
      </Container>
    </header>
  )
}
