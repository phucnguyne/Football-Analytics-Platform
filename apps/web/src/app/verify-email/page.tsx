import { Suspense } from 'react'
import { AccountForm } from '@/components/account/AccountForm'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { accountLinksEnabled } from '@/lib/account/config'

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="login" />}>
      <AccountForm mode="verify-email" enabled={accountLinksEnabled('REGISTER')} legacyEnabled={accountLinksEnabled('LEGACY_VERIFY')} />
    </Suspense>
  )
}
