import { createPrismaClient } from './create-client'
import { env } from '@app/config'
import { queryTimingEnabled, timeQuery } from './query-timing'

const prismaClientSingleton = () => {
  const client = createPrismaClient(env.DATABASE_URL)
  return client.$extends({
    query: {
      $allOperations({ args, query }) {
        return queryTimingEnabled ? timeQuery(() => query(args)) : query(args)
      },
    },
  })
}

declare global {
  var prismaGlobal: undefined | ReturnType<typeof prismaClientSingleton>
}

const prisma = globalThis.prismaGlobal ?? prismaClientSingleton()

export default prisma

if (env.NODE_ENV !== 'production') globalThis.prismaGlobal = prisma
