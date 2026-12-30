export function pickOwn<T, F = T>(
  record: Readonly<Record<string, T | undefined>>,
  key: string,
  fallback: F,
): T | F {
  if (Object.hasOwn(record, key)) {
    const val = record[key];
    if (val !== undefined) return val;
  }
  return fallback;
}
