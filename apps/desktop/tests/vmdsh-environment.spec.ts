import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { vmdshDesktopEnvironment } from '../src/vmdsh-environment.ts'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'vmdsh-install-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'VMDSH'))
  return root
}

describe('installed VMDSH data ownership', () => {
  it('keeps a fresh installation away from upstream DSH profiles and the app bundle', () => {
    const root = fixture()
    const env = vmdshDesktopEnvironment(root, { PATH: 'tools' })
    expect(env.DSH_HOME).toBe(join(root, 'VMDSH', 'home'))
    expect(env.VEYRUN_VM_DATA_DIR).toBe(join(root, 'VMDSH', 'vm-data'))
    expect(env.DSH_DESKTOP_USER_DATA_DIR).toBe(join(root, 'VMDSH', 'desktop'))
    expect(env.PATH).toBe('tools')
  })

  it('adopts machine-local data references without copying credentials or guest disks', () => {
    const root = fixture()
    writeFileSync(join(root, 'VMDSH', 'runtime.json'), JSON.stringify({
      homeDirectory: join(root, 'existing-home'), vmDataDirectory: join(root, 'existing-vms'),
    }))
    const inherited = { DSH_HOME: join(root, 'explicit-home') }
    const env = vmdshDesktopEnvironment(root, inherited)
    expect(env.DSH_HOME).toBe(inherited.DSH_HOME)
    expect(env.VEYRUN_VM_DATA_DIR).toBe(join(root, 'existing-vms'))
    expect(inherited).toEqual({ DSH_HOME: join(root, 'explicit-home') })
  })

  it.each([{ homeDirectory: 'relative' }, { vmDataDirectory: 'bad\0path' }, { secret: 'unsupported' }])(
    'rejects invalid machine-local settings %j', (settings) => {
      const root = fixture()
      writeFileSync(join(root, 'VMDSH', 'runtime.json'), JSON.stringify(settings))
      expect(() => vmdshDesktopEnvironment(root, {})).toThrow()
    },
  )
})
