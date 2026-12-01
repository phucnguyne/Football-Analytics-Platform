import { Suspense } from 'react'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { accountLinksEnabled } from '@/lib/account/config'
import { AuthEntry } from './AuthEntry'

export function AuthEntryPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="login" />}>
      <AuthEntry registration={accountLinksEnabled('REGISTER')} recovery={accountLinksEnabled('RESET')}
        legacy={accountLinksEnabled('LEGACY_VERIFY')} />
    </Suspense>
  )
}
