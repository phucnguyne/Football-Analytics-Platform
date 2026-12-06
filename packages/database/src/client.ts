import { PrismaClient } from '@prisma/client'
import { env } from '@app/config'
import { queryTimingEnabled, timeQuery } from './query-timing'

const prismaClientSingleton = () => {
  const client = new PrismaClient({
    datasources: {
      db: { url: env.DATABASE_URL },
    },
  })
  if (queryTimingEnabled) client.$use((params, next) => timeQuery(() => next(params)))
  return client
}

declare global {
  var prismaGlobal: undefined | ReturnType<typeof prismaClientSingleton>
}

const prisma = globalThis.prismaGlobal ?? prismaClientSingleton()

export default prisma

if (env.NODE_ENV !== 'production') globalThis.prismaGlobal = prisma
