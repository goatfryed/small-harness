export function matchesRef(key: string, ref: string): boolean {
  const unwrapped = ref.startsWith("[[") && ref.endsWith("]]") ? ref.slice(2, -2) : ref;
  if (/[*?[]/.test(unwrapped)) return new Bun.Glob(unwrapped).match(key);
  const normalized = unwrapped.replace(/\.md$/, "").replace(/\.tt$/, "") + ".tt";
  return key === normalized || key.endsWith(`/${normalized}`);
}
