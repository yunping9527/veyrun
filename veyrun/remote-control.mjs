/** Build the pinned official AA bridge for the desktop-owned plugin installer. */
import { existsSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { developmentEnvironment } from './development.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const bridge = resolve(root, 'integrations/agents-anywhere/dsh-bridge-next')
const environment = developmentEnvironment(root, process.env)
async function run(command, args, cwd) {
  await new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env: environment, stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code, signal) => code === 0 ? resolveRun() : reject(new Error(`Remote control setup failed (${code ?? signal})`)))
  })
}
const command = process.platform === 'win32' ? 'npm.cmd' : 'npm'
if (!existsSync(resolve(bridge, 'node_modules/.package-lock.json'))) await run(command, ['ci', '--no-audit', '--no-fund'], bridge)
await run(command, ['rebuild', '@dataiku/uv', 'esbuild'], bridge)
await run(command, ['run', 'build'], bridge)
const manifest = JSON.parse(readFileSync(resolve(bridge, 'package.json'), 'utf8'))
console.log(`Prepared official Agents Anywhere bridge ${manifest.version}.`)
console.log('Open VMDSH → Plugins → Add plugin and install this local package:')
console.log(`link:${bridge}`)
console.log('Enable the plugin, restart VMDSH, then open Remote control. Desktop owns its profile; this script does not modify it.')
