import { copyFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, extname, join } from 'node:path'

const require = createRequire(import.meta.url)
const manifest = require.resolve('@node-rs/argon2/package.json')
const resolveBinding = createRequire(manifest)
const { optionalDependencies } = JSON.parse(readFileSync(manifest, 'utf8'))

// The native loader checks for platform binaries beside index.js. This keeps
// the trace inside the loader's physical package directory on pnpm and Vercel.
for (const name of Object.keys(optionalDependencies)) {
  let binding
  try {
    binding = resolveBinding.resolve(name)
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
    continue
  }
  if (extname(binding) === '.node') copyFileSync(binding, join(dirname(manifest), basename(binding)))
}
