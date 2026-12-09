/** Isolated Veyrun configuration for the supported DSH development launchers. */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { veyrunProduct } from './product.mjs'

/**
 * Select private Veyrun state without adopting an installed DSH profile.
 * @param {string} root - Checkout root.
 * @param {NodeJS.ProcessEnv} environment - Launch environment.
 * @returns {NodeJS.ProcessEnv} Environment for the supported DSH launcher.
 */
export function developmentEnvironment(root, environment) {
  const selected = Object.fromEntries(Object.entries(environment).filter(([name]) =>
    name !== 'ELECTRON_RUN_AS_NODE' && name !== 'DSH_BUILD_CLIENT_PROFILE' && !name.startsWith('DSH_CLIENT_')))
  const localFile = resolve(root, '.local/veyrun/vm-runtime.json')
  const vm = existsSync(localFile) ? JSON.parse(readFileSync(localFile, 'utf8')) : {}
  const compactionFile = resolve(root, '.local/veyrun/compaction.json')
  const compaction = existsSync(compactionFile) ? JSON.parse(readFileSync(compactionFile, 'utf8')) : {}
  const provider = environment.VEYRUN_COMPACTION_PROVIDER ?? compaction.provider ?? ''
  const model = environment.VEYRUN_COMPACTION_MODEL ?? compaction.model ?? ''
  if (typeof provider !== 'string' || typeof model !== 'string' || (provider.length === 0) !== (model.length === 0)) {
    throw new Error('Configure both compaction provider and model, or leave both empty to follow the conversation model.')
  }
  const supervisorFile = resolve(root, '.local/veyrun/supervisor.json')
  const supervisor = existsSync(supervisorFile) ? JSON.parse(readFileSync(supervisorFile, 'utf8')) : {}
  const supervisorProvider = environment.VEYRUN_SUPERVISOR_PROVIDER ?? supervisor.provider ?? ''
  const supervisorModel = environment.VEYRUN_SUPERVISOR_MODEL ?? supervisor.model ?? ''
  if (typeof supervisorProvider !== 'string' || typeof supervisorModel !== 'string' || (supervisorProvider.length === 0) !== (supervisorModel.length === 0)) {
    throw new Error('Configure both supervisor provider and model, or leave both empty to disable independent supervision.')
  }
  // A slow local reviewer needs a wider review budget than the shipped default; both knobs stay optional.
  const supervisorTimeoutMs = environment.VEYRUN_SUPERVISOR_TIMEOUT_MS ?? supervisor.timeoutMs
  const supervisorInputChars = environment.VEYRUN_SUPERVISOR_INPUT_CHARS ?? supervisor.inputChars
  for (const [label, value] of [['supervisor timeout', supervisorTimeoutMs], ['supervisor input', supervisorInputChars]]) {
    if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value) || value <= 0)) {
      throw new Error(`Configure ${label} as a positive integer, or leave it out to use the shipped default.`)
    }
  }
  // Direct guest networking is an explicit opt-in: without it the VM keeps egress
  // on the host proxy, so ICMP and TCP connect probes stay unavailable.
  const networkFile = resolve(root, '.local/veyrun/vm-network.json')
  const network = existsSync(networkFile) ? JSON.parse(readFileSync(networkFile, 'utf8')) : {}
  const unrestricted = environment.VEYRUN_VM_UNRESTRICTED ?? (network.unrestricted === true ? '1' : undefined)
  if (unrestricted !== undefined && unrestricted !== '1' && unrestricted !== '0') {
    throw new Error('Configure VEYRUN_VM_UNRESTRICTED as 1 or 0, or leave it out to keep restricted guest networking.')
  }
  return {
    ...selected,
    VEYRUN_VM_DATA_DIR: environment.VEYRUN_VM_DATA_DIR || vm.dataDirectory || resolve(root, '.local/vm-data'),
    VEYRUN_VM_WORKSPACE_DIR: resolve(root, '.local/vm-workspaces'),
    DSH_HOME: resolve(root, environment.VEYRUN_HOME || '.local/veyrun/home'),
    DSH_DESKTOP_USER_DATA_DIR: resolve(root, '.local/veyrun/desktop'),
    DSH_DESKTOP_MAIN_INSPECT_PORT: '19229',
    DSH_DESKTOP_RENDERER_DEBUG_PORT: '19222',
    DSH_DESKTOP_HOST_INSPECT_PORT: '19230',
    DSH_DESKTOP_OPEN_DEVTOOLS: '0',
    DSH_CLIENT_TITLE: veyrunProduct(environment).name,
    VEYRUN_COMPACTION_PROVIDER: provider,
    VEYRUN_COMPACTION_MODEL: model,
    VEYRUN_SUPERVISOR_PROVIDER: supervisorProvider,
    VEYRUN_SUPERVISOR_MODEL: supervisorModel,
    ...supervisorTimeoutMs === undefined ? {} : { VEYRUN_SUPERVISOR_TIMEOUT_MS: String(supervisorTimeoutMs) },
    ...supervisorInputChars === undefined ? {} : { VEYRUN_SUPERVISOR_INPUT_CHARS: String(supervisorInputChars) },
    ...unrestricted === undefined ? {} : { VEYRUN_VM_UNRESTRICTED: unrestricted },
  }
}
