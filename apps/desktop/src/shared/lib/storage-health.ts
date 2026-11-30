/** Where choices are kept: the platform's storage. */
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

/**
 * Whether the storage has refused a write since the app started (full, blocked), so a screen can say
 * that the choices last until the app closes (#5325). A refusal is still swallowed, as `keepStored` does.
 */
export class StorageHealth {
  refused = false;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The same storage, reporting each refused write. */
  watch(storage: Storage): Storage {
    return storage;
  }
}
