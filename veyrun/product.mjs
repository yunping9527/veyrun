/** Product naming shared by the fork launcher and remote installer configuration. */
export function veyrunProduct(environment = process.env) {
  const name = (environment.VEYRUN_PRODUCT_NAME || 'VMDSH').trim()
  const artifact = (environment.VEYRUN_ARTIFACT_NAME || 'vmdsh').trim()
  if (!name || name.length > 60 || /[\\/:*?"<>|\x00-\x1f]/u.test(name)) throw new Error('Invalid Veyrun product name')
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/u.test(artifact)) throw new Error('Invalid Veyrun artifact name')
  return { name, artifact }
}
