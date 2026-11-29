import { afterEach, describe, expect, test } from "bun:test";
import { memoryPlatform } from "../fixtures.ts";

const { AppStore } = await import("../../src/lib/app-store.ts");

const stores: Array<{ dispose?(): void }> = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.dispose?.();
});

/** Through the real store: the roster's refusal reaches the host row the page and the banner read (#5002). */
describe("Reconnect on a host with no stored token (#5002)", () => {
  test("the host row turns refused, which is the state that offers Pair again,", async () => {
    const phone = memoryPlatform(false, "en");
    const store = new AppStore(phone.platform, { baseDelayMs: 600_000 });
    stores.push(store as never);
    const id = await store.roster.add({ name: "alfa", url: "ws://127.0.0.1:1", token: "tok-fake" });
    phone.tokens.delete(id);
    await store.roster.reconnect(id);
    expect(store.getState().hosts.find((h) => h.id === id)?.status).toBe("unauthorized");
  });
});
