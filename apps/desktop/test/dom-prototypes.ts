// The DOM classes' prototypes as a test run leaves them. No import of the app or of bun:test: the
// test preload (scripts/test/isolation.ts) loads this before any file does.

type Members = Record<PropertyKey, PropertyDescriptor>;

/** The own members of every DOM class's prototype, as they were when taken. */
export type PrototypeSnapshot = Map<object, { name: string; members: Members }>;

/** `symbols: false` leaves the symbol members out: a helper hangs `util.inspect.custom` on Node once. */
interface PrototypeKeys {
  symbols: boolean;
}

const WITH_SYMBOLS: PrototypeKeys = { symbols: true };

function keysOf(members: object, keys: PrototypeKeys): PropertyKey[] {
  return Reflect.ownKeys(members).filter((key) => keys.symbols || typeof key === "string");
}

/** The own members of every DOM class's prototype, as they are now. */
export function snapshotPrototypes(keys: PrototypeKeys = WITH_SYMBOLS): PrototypeSnapshot {
  const snapshot: PrototypeSnapshot = new Map();
  // happy-dom's EventTarget, the root of its classes: the global one is Bun's, kept for the daemon.
  const root = Object.getPrototypeOf(Node.prototype) as object;
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    let value: unknown;
    try {
      value = (globalThis as Record<string, unknown>)[name];
    } catch {
      continue;
    }
    if (typeof value !== "function" || !/^[A-Z]/.test(name)) continue;
    const proto = (value as { prototype?: object }).prototype;
    if (!proto || snapshot.has(proto)) continue;
    // DOM classes only: Bun's and the language's own classes are not ours to restore.
    if (proto !== root && !root.isPrototypeOf(proto)) continue;
    const all = Object.getOwnPropertyDescriptors(proto) as Members;
    const members: Members = {};
    for (const key of keysOf(all, keys)) members[key] = all[key] as PropertyDescriptor;
    snapshot.set(proto, { name, members });
  }
  return snapshot;
}

/**
 * Puts every prototype back as it was: members added are deleted, members replaced are restored.
 * Returns what it changed, as `Class.prototype.member`.
 */
export function restorePrototypes(
  snapshot: PrototypeSnapshot,
  keys: PrototypeKeys = WITH_SYMBOLS,
): string[] {
  const changed: string[] = [];
  for (const [proto, { name, members: before }] of snapshot) {
    const now = Object.getOwnPropertyDescriptors(proto) as Members;
    for (const key of keysOf(now, keys)) {
      if (Object.hasOwn(before, key)) continue;
      Reflect.deleteProperty(proto, key);
      changed.push(`${name}.prototype.${String(key)}`);
    }
    for (const key of Reflect.ownKeys(before)) {
      const was = before[key] as PropertyDescriptor;
      const is = now[key];
      if (is && is.value === was.value && is.get === was.get && is.set === was.set) continue;
      Object.defineProperty(proto, key, was);
      changed.push(`${name}.prototype.${String(key)}`);
    }
  }
  return changed;
}
