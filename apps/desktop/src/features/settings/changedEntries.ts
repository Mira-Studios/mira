/** The entries of `next` that differ from `previous`. */
export function changedEntries<T extends object>(previous: Partial<T>, next: Partial<T>): Partial<T> {
  const changed: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) changed[key] = next[key];
  }
  return changed;
}
