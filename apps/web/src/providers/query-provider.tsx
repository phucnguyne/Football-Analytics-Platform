'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSession } from 'next-auth/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'

function SessionQueries({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
        gcTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
      },
    },
  }))

  useEffect(() => () => client.clear(), [client])
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

export default function QueryProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession()
  const sessionKey = session?.sessionId ?? 'guest'
  const previousSession = useRef(sessionKey)
  useEffect(() => {
    if (previousSession.current === sessionKey) return
    previousSession.current = sessionKey
    navigator.serviceWorker?.controller?.postMessage({ type: 'close-match-notifications' })
  }, [sessionKey])
  return <SessionQueries key={sessionKey}>{children}</SessionQueries>
}
