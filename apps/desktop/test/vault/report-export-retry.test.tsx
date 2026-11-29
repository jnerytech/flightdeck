import { afterEach, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { VaultReport } = await import("../../src/features/vault/vault-report.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/**
 * #4994: the banner's Try again re-sends a command and drops its answer. A refused Export CSV must not
 * offer it, because the file would never be saved: the person presses Export CSV again.
 */
test("Export CSV sends vault.report with the banner retry off", async () => {
  const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang("en");
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["actions"] }]);
  const csvOptions: unknown[] = [];
  store.hostCommand = (async (
    _host: string,
    type: string,
    payload: { format?: string },
    options?: unknown,
  ) => {
    if (type === "vault.decisions") return { decisions: [] };
    if (payload.format === "csv") csvOptions.push(options);
    return { rows: [{ secretId: "s1", requester: "claude", outcome: "allowed", count: 4 }] };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <VaultReport store={store} />
    </TContext.Provider>,
  );
  await act(async () => {});
  await settleMaybe(() => screen.queryByRole("button", { name: "Export CSV" }) !== null, 3000);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  });
  await settleMaybe(() => csvOptions.length === 1, 3000);
  expect(csvOptions).toEqual([{ retry: false }]);
});
