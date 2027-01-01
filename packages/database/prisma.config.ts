import 'dotenv/config'
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Client generation also runs during installation, before credentials are available.
  datasource: process.env.DATABASE_URL ? { url: process.env.DATABASE_URL } : undefined,
})
