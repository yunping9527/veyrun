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
  }
}
