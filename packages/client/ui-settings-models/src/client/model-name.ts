/** Short display labels never change an inference identifier.
 * @param name - full local model name.
 * @returns shortened display label.
 */
export function localModelName(name: string): string {
  return (name.split('/').at(-1) ?? name)
    .replace(/:.*$/u, '').replace(/-GGUF$/iu, '')
    .replace(/-abliterated/giu, '').replace(/[-_]+/gu, ' ').trim()
}

/** Read display names already persisted by the ordinary provider editor.
 * @param value - provider settings value.
 * @returns saved labels indexed by provider identifier.
 */
export function savedLocalNames(value: unknown): ReadonlyMap<string, string> {
  const result = new Map<string, string>()
  if (typeof value !== 'object' || value === null || !('providers' in value)
    || typeof value.providers !== 'object' || value.providers === null) return result
  const providers = value.providers as Record<string, unknown>
  for (const [provider, profile] of Object.entries(providers)) {
    if (typeof profile !== 'object' || profile === null || !('models' in profile) || !Array.isArray(profile.models)) continue
    const model: unknown = profile.models[0]
    if (typeof model === 'object' && model !== null && 'name' in model && typeof model.name === 'string') result.set(provider, model.name)
  }
  return result
}
