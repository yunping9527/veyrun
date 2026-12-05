// Keep package provenance without shipping the build machine's account paths.
export function sanitizeBuildMetadata(value) {
  if (typeof value === 'string') return value
    .replace(/\/Users\/[^/\s"']+/g, '/Users/build')
    .replace(/\/home\/[^/\s"']+/g, '/home/build');
  if (Array.isArray(value)) return value.map(sanitizeBuildMetadata);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, sanitizeBuildMetadata(item)])
  );
  return value;
}
