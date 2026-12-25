/** Exact, linear-time single-span replacement, not a quadratic matrix on long text. */
export function versionDiff(before: string, after: string) {
  const a = Array.from(before),
    b = Array.from(after);
  let prefix = 0,
    end = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix])
    prefix++;
  while (
    end < a.length - prefix &&
    end < b.length - prefix &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  return {
    prefix: a.slice(0, prefix).join(""),
    removed: a.slice(prefix, a.length - end).join(""),
    added: b.slice(prefix, b.length - end).join(""),
    suffix: a.slice(a.length - end).join(""),
  };
}
