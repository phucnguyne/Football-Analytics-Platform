const { createPrismaClient, postgresOptions } = require('@app/database/src/create-client')

test('the pg adapter preserves the selected schema, pool limit and strict TLS', () => {
  const { pool, schema } = postgresOptions(
    'postgresql://db.example:6543/football?pgbouncer=true&schema=stats&connection_limit=3&connect_timeout=10&pool_timeout=4&sslmode=require',
  )
  expect(schema).toBe('stats')
  expect(pool).toMatchObject({ max: 3, connectionTimeoutMillis: 4000 })
  expect(pool.connectionString).toBe('postgresql://db.example:6543/football?sslmode=verify-full')
})

test('local databases use the public schema and a finite connection timeout', () => {
  expect(postgresOptions('postgresql://127.0.0.1/ci')).toMatchObject({
    schema: 'public', pool: { connectionTimeoutMillis: 5000 },
  })
})

test('missing credentials or invalid pool options fail before opening a connection', () => {
  expect(() => createPrismaClient('')).toThrow('DATABASE_URL is required')
  expect(() => createPrismaClient('postgresql://localhost/ci?connection_limit=-1')).toThrow('connection_limit')
  expect(() => createPrismaClient('postgresql://localhost/ci?connect_timeout=NaN')).toThrow('connect_timeout')
})

test.each([5432, 6543])('Supabase pooler on port %i verifies the server with its own CA', port => {
  const { pool } = postgresOptions(`postgresql://aws-0.pooler.supabase.com:${port}/postgres?sslmode=require`)
  expect(pool.ssl).toEqual({ ca: expect.stringContaining('BEGIN CERTIFICATE'), rejectUnauthorized: true })
  expect(new URL(pool.connectionString).searchParams.has('sslmode')).toBe(false)
  expect(postgresOptions('postgresql://pooler.supabase.com.example/db').pool.ssl).toBeUndefined()
})
