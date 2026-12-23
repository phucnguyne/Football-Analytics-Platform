import dotenv from 'dotenv'

const audit = process.argv[2] === '--audit'
const apiFootball = process.argv[2] === '--api-football'
const playerMatches = process.argv[2] === '--player-matches'
const playerPitch = process.argv[2] === '--player-pitch'
const playerOpta = process.argv[2] === '--player-opta'
const soccerData = process.argv[2] === '--soccer-data'
const pitchApi = process.argv[2] === '--pitch-api'
const pitchAnalytics = process.argv[2] === '--pitch-api-analytics'
const matchDetails = process.argv[2] === '--match-details'
const namedOperation = audit || apiFootball || playerMatches || playerPitch || playerOpta || matchDetails || soccerData || pitchApi || pitchAnalytics
const environment = process.argv[namedOperation ? 3 : 2]
const envFiles: Record<string, string> = {
  development: '.env.development',
  production: '.env.production',
}
const envFile = environment ? envFiles[environment] : undefined

if (!envFile) {
  throw new Error('Choose an environment: development or production.')
}

const result = dotenv.config({ path: envFile, override: true, quiet: true })
if (result.error || !result.parsed?.DATABASE_URL) {
  throw new Error(`Could not load ${envFile}. Copy and configure its matching example file first.`)
}
if (!namedOperation && !result.parsed.FOOTBALL_DATA_API_KEY?.trim()) {
  throw new Error(`FOOTBALL_DATA_API_KEY is required in ${envFile} for fixture imports.`)
}

const operation = audit ? import('./audit-analytics')
  : apiFootball ? import('./import-api-football')
  : playerMatches ? import('./import-player-matches')
  : playerPitch ? import('./import-player-pitch')
  : playerOpta ? import('./import-player-opta')
  : soccerData ? import('./import-soccer-data')
  : pitchApi ? import('./import-pitch-api')
  : pitchAnalytics ? import('./import-pitch-api-analytics')
  : matchDetails ? import('./sync-match-details') : import('./sync-current')
void operation.catch((error) => {
  console.error(error)
  process.exitCode = 1
})
