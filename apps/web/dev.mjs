import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const web = new URL('./', import.meta.url)
const database = new URL('../../packages/database/', import.meta.url)
const fromWeb = createRequire(new URL('package.json', web))
const fromNext = createRequire(fromWeb.resolve('next/package.json'))
const fromDatabase = createRequire(new URL('package.json', database))

const args = process.argv.slice(2)
const webProcess = spawn(process.execPath, [fromWeb.resolve('next/dist/bin/next'), 'dev', ...args], {
  cwd: web,
  stdio: 'inherit',
})

let worker
if (!args.includes('--help') && !args.includes('-h')) {
  const { loadEnvConfig } = fromNext('@next/env')
  const { combinedEnv } = loadEnvConfig(fileURLToPath(web), true)
  const { DATABASE_URL, FOOTBALL_DATA_API_KEY, FOOTBALL_DATA_API_URL } = combinedEnv
  let localDatabase = false
  if (DATABASE_URL) {
    try {
      const url = new URL(DATABASE_URL)
      localDatabase = ['postgres:', 'postgresql:'].includes(url.protocol)
        && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    } catch {
      // Next reports invalid database configuration during startup.
    }
  }

  if (localDatabase && FOOTBALL_DATA_API_KEY?.trim()) {
    console.log('[Live] Starting automatic local score sync (every minute)')
    worker = spawn(process.execPath, [
      '--import', pathToFileURL(fromDatabase.resolve('tsx')).href, 'scripts/sync-live.ts', '--watch', '--scores-only',
    ], {
      cwd: database,
      env: { ...process.env, NODE_ENV: 'development', DATABASE_URL, FOOTBALL_DATA_API_KEY, FOOTBALL_DATA_API_URL },
      stdio: 'inherit',
    })
  } else if (localDatabase) {
    console.warn('[Live] Set FOOTBALL_DATA_API_KEY in the web environment to enable automatic score sync.')
  }
}

let stopping = false
function stop(signal) {
  if (stopping) return
  stopping = true
  worker?.kill(signal)
  webProcess.kill(signal)
}

process.once('SIGINT', () => stop('SIGINT'))
process.once('SIGTERM', () => stop('SIGTERM'))
webProcess.once('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
  stop('SIGTERM')
})
webProcess.once('exit', (code) => {
  process.exitCode = code ?? 0
  stop('SIGTERM')
})
worker?.once('error', (error) => console.error('[Live] Could not start automatic sync:', error.message))
worker?.once('exit', (code, signal) => {
  if (!stopping) console.error('[Live] Automatic score sync stopped:', code ?? signal)
})
