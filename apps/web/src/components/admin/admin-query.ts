import { useQuery } from '@tanstack/react-query'

export class AdminRequestError extends Error {
  constructor(public status: number) {
    super('Administration request failed')
  }
}

export async function adminRequest(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, cache: 'no-store' })
  if (!response.ok) throw new AdminRequestError(response.status)
  return response
}

export function useAdminQuery<T>(params: URLSearchParams) {
  const search = params.toString()
  return useQuery<T>({
    queryKey: ['admin', search],
    queryFn: async ({ signal }) => (await adminRequest(`/api/admin?${search}`, { signal })).json(),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  })
}
