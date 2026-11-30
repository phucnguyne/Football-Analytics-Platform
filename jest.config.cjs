// Deployment checks can inherit NODE_ENV=production, which disables React's act().
process.env.NODE_ENV = 'test'

module.exports = {
  roots: ['<rootDir>/apps', '<rootDir>/packages'],
  modulePathIgnorePatterns: ['<rootDir>/(apps|packages)/[^/]+/(?:[.]next|dist|build)/'],
  testEnvironment: 'node',
  testMatch: ['<rootDir>/apps/web/tests/**/*.test.cjs'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/apps/web/src/$1',
    '^@app/database/src/(.*)$': '<rootDir>/packages/database/src/$1',
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: {
        target: 'ES2022',
        module: 'CommonJS',
        jsx: 'react-jsx',
        esModuleInterop: true,
        isolatedModules: true,
      },
      diagnostics: false,
    }],
  },
  collectCoverageFrom: [
    'apps/*/src/**/*.{ts,tsx}',
    'packages/*/src/**/*.{ts,tsx}',
    '!**/*.d.ts',
    '!**/{.next,build,dist,generated}/**',
  ],
  coverageReporters: ['text-summary', 'json-summary', 'lcov'],
  clearMocks: true,
}
