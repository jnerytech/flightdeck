import { describe, expect, test } from "bun:test";
import { keepStored } from "@/shared/lib/index.ts";
import { StorageHealth } from "@/shared/lib/storage-health.ts";

function refusingStorage() {
  return {
    getItem: (_key: string): string | null => null,
    setItem: (_key: string, _value: string): void => {
      throw new Error("QuotaExceededError");
    },
  };
}

describe("StorageHealth (#5325)", () => {
  test("a refused choice is recorded, and a later kept one clears it", () => {
    const health = new StorageHealth();
    const base = refusingStorage();
    const storage = health.watch(base);
    keepStored(storage, "flightdeck.theme", "dark");
    const refused = health.refused;
    base.setItem = () => {};
    keepStored(storage, "flightdeck.theme", "light");
    expect({ refused, after: health.refused }).toEqual({ refused: true, after: false });
  });

  test("a refused write that is not a kept choice is not recorded, and still throws", () => {
    const health = new StorageHealth();
    const storage = health.watch(refusingStorage());
    let thrown = false;
    try {
      storage.setItem("flightdeck.inbox", "[]");
    } catch {
      thrown = true;
    }
    expect({ thrown, refused: health.refused }).toEqual({ thrown: true, refused: false });
  });

  test("a refusal of another key does not clear the first one", () => {
    const health = new StorageHealth();
    const storage = health.watch(refusingStorage());
    keepStored(storage, "a", "1");
    keepStored(storage, "b", "1");
    expect(health.refused).toBe(true);
  });
});
