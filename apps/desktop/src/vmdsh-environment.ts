/** Private data locations for an installed VMDSH application. */
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import z from 'zod'

const absoluteDirectory = z.string().min(1).refine(value => isAbsolute(value) && !value.includes('\0'))
const runtimeSettings = z.object({
  homeDirectory: absoluteDirectory.optional(),
  desktopDirectory: absoluteDirectory.optional(),
  vmDataDirectory: absoluteDirectory.optional(),
  vmWorkspaceDirectory: absoluteDirectory.optional(),
}).strict()

type InstalledEnvironment = NodeJS.ProcessEnv & {
  DSH_HOME: string
  DSH_DESKTOP_USER_DATA_DIR: string
  VEYRUN_VM_DATA_DIR: string
  VEYRUN_VM_WORKSPACE_DIR: string
  DSH_CLIENT_TITLE: string
}

/**
 * Read optional machine-local paths without placing private configuration in an installer.
 * @param applicationData - Operating-system application data directory.
 * @param environment - Explicit launcher settings take precedence over the local file.
 * @returns Installed application environment, isolated from upstream DSH by default.
 */
export function vmdshDesktopEnvironment(applicationData: string, environment: NodeJS.ProcessEnv): InstalledEnvironment {
  const root = join(applicationData, 'VMDSH')
  const file = join(root, 'runtime.json')
  const settings = existsSync(file) ? runtimeSettings.parse(JSON.parse(readFileSync(file, 'utf8'))) : {}
  return {
    ...environment,
    DSH_HOME: environment.DSH_HOME || settings.homeDirectory || join(root, 'home'),
    DSH_DESKTOP_USER_DATA_DIR: environment.DSH_DESKTOP_USER_DATA_DIR || settings.desktopDirectory || join(root, 'desktop'),
    VEYRUN_VM_DATA_DIR: environment.VEYRUN_VM_DATA_DIR || settings.vmDataDirectory || join(root, 'vm-data'),
    VEYRUN_VM_WORKSPACE_DIR: environment.VEYRUN_VM_WORKSPACE_DIR || settings.vmWorkspaceDirectory || join(root, 'vm-workspaces'),
    DSH_CLIENT_TITLE: environment.DSH_CLIENT_TITLE || environment.VEYRUN_PRODUCT_NAME || 'VMDSH',
  }
}
