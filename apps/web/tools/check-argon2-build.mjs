import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const trace = realpathSync(fileURLToPath(new URL('../.next/server/app/api/auth/[...nextauth]/route.js.nft.json', import.meta.url)))
const { files } = JSON.parse(readFileSync(trace, 'utf8'))
const binaries = files.filter((file) => file.includes('argon2') && file.endsWith('.node'))
if (!binaries.length) throw new Error('The NextAuth route must trace an Argon2 binary')
for (const file of binaries) {
  const binary = resolve(dirname(trace), file)
  if (realpathSync(binary) !== binary) throw new Error('The NextAuth route traced an Argon2 binary through a symlink')
}

const standaloneRequire = createRequire(new URL('../.next/standalone/server.js', import.meta.url))
const { hash, verify } = standaloneRequire('./node_modules/.pnpm/node_modules/@node-rs/argon2')
const password = 'Build check password for packaged Argon2id'
const encoded = await hash(password)
if (!encoded.startsWith('$argon2id$') || !await verify(encoded, password)) {
  throw new Error('The packaged Argon2id binary failed its round trip')
}
