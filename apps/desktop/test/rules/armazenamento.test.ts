import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { memoryPlatform, TOKEN } from "../fixtures.ts";
import { legacyDaemon } from "../legacy-daemon.ts";
import { addedSecret } from "../vault/added-secret.ts";
import { settlePlain as settle } from "../wait.ts";

const { AppStore } = await import("../../src/lib/app-store.ts");

setDefaultTimeout(30_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const ALLOW = [{ match: { requester: "claude", action: "deploy-staging" }, decision: "allow" }];

/** A daemon with the actions service, and a store with a secret allowed there and one that is not. */
async function setup(platform = memoryPlatform().platform) {
  const store = new AppStore(platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  const daemon = legacyDaemon(cleanups);
  daemon.features.push("actions");
  const hostId = await store.roster.add({ name: "alfa", url: daemon.url, token: TOKEN });
  await settle(() => store.getState().hosts[0]?.hostInfo != null);
  const here = await addedSecret(store, {
    name: "staging",
    type: "token",
    value: "v1",
    tags: ["staging"],
    allowedHosts: [hostId],
  });
  const elsewhere = await addedSecret(store, {
    name: "outro",
    type: "token",
    value: "v2",
    allowedHosts: ["outro-host"],
  });
  const sent = () =>
    daemon.commands.filter((c) => c.type === "vault.rules.set").map((c) => c.payload);
  return { store, daemon, hostId, here, elsewhere, sent, platform };
}

describe("regras-armazenamento: the app keeps each secret's rules and hands them to the daemon", () => {
  test("saving sends the rules with the secret's tags to the host and keeps them for the next start", async () => {
    const { store, here, sent, platform } = await setup();
    expect(await store.vaultRules.set(here.id, ALLOW)).toEqual({ ok: true });
    expect(sent()).toEqual([{ secretId: here.id, tags: ["staging"], rules: ALLOW }]);
    expect(store.vaultRules.get(here.id)).toEqual(ALLOW);
    const again = new AppStore(platform, { baseDelayMs: 60_000 });
    cleanups.push(() => again.dispose());
    expect(again.vaultRules.get(here.id)).toEqual(ALLOW);
  });

  test("on connect, the rules of each secret allowed for that host go to it, and no other secret's", async () => {
    const { store, daemon, here, elsewhere, sent, platform } = await setup();
    await store.vaultRules.set(here.id, ALLOW);
    await store.vaultRules.set(elsewhere.id, ALLOW);
    store.dispose();
    daemon.commands.length = 0;
    // The app starts again on the same storage and connects to the same daemon.
    const again = new AppStore(platform, { baseDelayMs: 60_000 });
    cleanups.push(() => again.dispose());
    await again.init();
    await settle(() => sent().length > 0);
    expect(sent()).toEqual([{ secretId: here.id, tags: ["staging"], rules: ALLOW }]);
    expect(JSON.stringify(daemon.commands)).not.toContain(elsewhere.id);
  });

  test("rules a host refuses on connect show as a notice with its reason", async () => {
    const { store, daemon, here, platform } = await setup();
    await store.vaultRules.set(here.id, ALLOW);
    store.dispose();
    daemon.refuse.set("vault.rules.set", "regra inválida");
    // The daemon still holds the saved rules from the first save, and a host that holds them is not out of force
    // (#4634): this one cannot say what it holds, so the refusal is the notice.
    daemon.refuse.set("vault.rules.get", "sem leitura");
    const again = new AppStore(platform, { baseDelayMs: 60_000 });
    cleanups.push(() => again.dispose());
    await again.init();
    // weaker: the notice now names the host and the secret around the reason (#3754), in the app's language, so it holds both
    const said = (n: { text: string }) =>
      n.text.includes("regra inválida") && n.text.includes("alfa") && n.text.includes("staging");
    await settle(() => again.getState().notices.some(said));
    expect(again.getState().notices.some(said)).toBe(true);
  });

  test("what the daemon refuses comes back with its reason, and the rules are not saved", async () => {
    const { store, daemon, here } = await setup();
    daemon.refuse.set("vault.rules.set", "allow para run_with_secret nunca é permitido");
    const result = await store.vaultRules.set(here.id, [
      { match: { purpose: "run_with_secret" }, decision: "allow" },
    ]);
    expect(result).toEqual({
      ok: false,
      code: "bad_request",
      message: "allow para run_with_secret nunca é permitido",
    });
    expect(store.vaultRules.get(here.id)).toEqual([]);
  });

  test("when a second host refuses, the first gets the saved rules back, so no host keeps rules the app did not save", async () => {
    const { store, daemon, here } = await setup();
    await store.vaultRules.set(here.id, ALLOW);
    const other = legacyDaemon(cleanups);
    other.features.push("actions");
    const otherId = await store.roster.add({ name: "pi", url: other.url, token: TOKEN });
    await settle(() => store.getState().hosts.every((h) => h.hostInfo != null));
    store.secrets.update(here.id, { allowedHosts: [store.getState().hosts[0]?.id ?? "", otherId] });
    other.refuse.set("vault.rules.set", "regra inválida");
    daemon.commands.length = 0;
    const looser = [{ id: "r1", match: {}, decision: "allow" }];
    expect(await store.vaultRules.set(here.id, looser)).toEqual({
      ok: false,
      code: "bad_request",
      message: "regra inválida",
    });
    const sent = daemon.commands.filter((c) => c.type === "vault.rules.set").map((c) => c.payload);
    expect(sent).toEqual([
      { secretId: here.id, tags: ["staging"], rules: looser },
      { secretId: here.id, tags: ["staging"], rules: ALLOW },
    ]);
    expect(store.vaultRules.get(here.id)).toEqual(ALLOW);
  });
});
