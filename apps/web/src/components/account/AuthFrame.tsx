import type { ReactNode } from 'react'
import Image from 'next/image'
import stadium from '@/assets/brand/broadcast-stadium.webp'
import stands from '@/assets/brand/broadcast-stands.webp'
import { BrandLink } from '@/components/navigation/BrandLink'

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-[min(48rem,calc(100svh_-_var(--site-header-height)))] lg:grid-cols-[1.2fr_1fr]">
      <div data-no-reveal className="relative isolate hidden items-end overflow-hidden bg-[#183247] p-10 text-white lg:flex xl:p-14 dark:bg-[#060a13]">
        <Image src={stadium} alt="" fill sizes="55vw" className="-z-20 object-cover object-[70%_50%] brightness-110 dark:hidden" />
        <Image src={stands} alt="" fill sizes="55vw" className="-z-20 hidden object-cover dark:block" />
        <div className="login-stadium-shade pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <BrandLink fullName />
      </div>
      <div className="grid place-items-center bg-background px-4 py-9 sm:px-8 lg:py-12">

        {children}
      </div>
    </div>
  )
}
