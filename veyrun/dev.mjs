/** Launch the DSH Desktop or Web application with private Veyrun development data. */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { developmentEnvironment } from './development.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [surface = 'desktop', ...options] = process.argv.slice(2)
if (!['desktop', 'web'].includes(surface) || options.some(option => option !== '--skip-build')) {
  console.error('Usage: node veyrun/dev.mjs <desktop|web> [--skip-build]')
  process.exit(1)
}
const environment = developmentEnvironment(root, process.env)
mkdirSync(environment.DSH_HOME, { recursive: true })
const script = options.includes('--skip-build') ? `start:${surface}` : `dev:${surface}`
const manager = process.env.npm_execpath ?? resolve(root, 'node_modules/pnpm/bin/pnpm.cjs')
const child = spawn(process.execPath, [manager, 'run', script], {
  cwd: root,
  env: environment,
  stdio: 'inherit',
})
child.once('error', error => { console.error(error.message); process.exitCode = 1 })
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { child.kill(signal) })
