/** Where choices are kept: the platform's storage. */
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

/**
 * Whether a choice kept with `keepStored` was refused by the storage (full, blocked) and not kept
 * since, so a screen can say the choices last until the app closes (#5325). Other writes are not
 * counted: a full storage that refuses an inbox write says nothing about a theme.
 */
export class StorageHealth {
  private readonly refusedKeys = new Set<string>();
  private readonly listeners = new Set<() => void>();
  /** Read by `useSyncExternalStore`: a boolean, so an unchanged state never re-renders. */
  refused = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The same storage, which also tells `keepStored` outcomes to this tracker. */
  watch(storage: Storage): Storage & { kept(key: string): void; refused(key: string): void } {
    return {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => storage.setItem(key, value),
      kept: (key) => this.settle(this.refusedKeys.delete(key)),
      refused: (key) => {
        const isNew = !this.refusedKeys.has(key);
        this.refusedKeys.add(key);
        this.settle(isNew);
      },
    };
  }

  private settle(changed: boolean): void {
    if (!changed) return;
    this.refused = this.refusedKeys.size > 0;
    for (const listener of this.listeners) listener();
  }
}
