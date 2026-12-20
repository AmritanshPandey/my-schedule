/**
 * Keeps an open form in step with what it edits. Sync, another tab or the app's
 * own housekeeping can replace the saved item while its form is open: what the
 * user typed stays, and fields they left alone take the new value, so saving
 * never undoes a change made elsewhere.
 */

/** A form's fields: plain values, or plain values by id. */
type Field = string | number | boolean | undefined | Record<string, string>;

function same(a: Field, b: Field): boolean {
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** `typed`, entry by entry: the user's own where it differs from `before`, else `after`. */
function followEntries(typed: Record<string, string>, before: Record<string, string>, after: Record<string, string>) {
  const ids = new Set([...Object.keys(typed), ...Object.keys(after)]);
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const value = typed[id] === before[id] ? after[id] : typed[id];
      return value === undefined ? [] : [[id, value]];
    }),
  );
}

/**
 * The form after the saved item changed from `before` to `after`. Fields named
 * together in `together` are one answer (an amount and its unit): changing
 * either keeps both.
 */
export function followSaved<T extends { [K in keyof T]: Field }>(
  typed: T,
  before: T,
  after: T,
  together: readonly (readonly (keyof T)[])[] = [],
): T {
  const next = { ...typed };
  for (const key of Object.keys(after) as (keyof T)[]) {
    const [mine, was, now]: Field[] = [typed[key], before[key], after[key]];
    const group = together.find((keys) => keys.includes(key)) ?? [key];
    if (typeof mine === "object" && typeof was === "object" && typeof now === "object") {
      next[key] = followEntries(mine, was, now) as T[keyof T];
    } else if (group.every((k) => same(typed[k], before[k]))) {
      next[key] = after[key];
    }
  }
  return next;
}
