import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostPage } = await import("../../src/features/hosts/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const host = {
  id: "h1",
  name: "pi",
  url: "ws://x",
  token: "",
  status: "online",
  info: null,
  hostInfo: {
    daemonVersion: "x",
    features: [],
    pause: { paused: false, running: 0 },
    keepAwake: { enabled: false, held: false, method: null, reason: null },
  },
  incompatibility: null,
  daemonUpdate: null,
  sessions: [],
};

/** The host page with its Settings tab open; `onReconnect` is the host screen's handler. */
async function settings(language: "en" | "pt-BR", onReconnect: () => Promise<void>) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  store.hostRequest = (async () => ({ ok: false, code: "x", message: "no" })) as never;
  store.hostCommand = (async () => null) as never;
  store.sessionLists.refresh = (async () => {}) as never;
  (store as unknown as { update(p: object): void }).update({ hosts: [host] });
  render(
    <TContext.Provider value={store.i18n.t}>
      <HostPage
        store={store}
        host={host as never}
        onRename={() => null}
        onReconnect={onReconnect}
        onOpenAutoApprovals={() => {}}
        onOpenHistory={() => {}}
        onOpenSession={() => {}}
        onOpenProject={() => {}}
        onSeeAllSessions={() => {}}
        onSeeAllProjects={() => {}}
        onNewSession={() => {}}
        onAddProject={() => {}}
        onRemove={() => {}}
      />
    </TContext.Provider>,
  );
  const tab = screen.queryByRole("tab", { name: language === "en" ? "Settings" : "Configurações" });
  expect(tab).not.toBeNull();
  await act(async () => {
    fireEvent.mouseDown(tab as HTMLElement, { button: 0 });
    fireEvent.click(tab as HTMLElement);
  });
  return store.i18n.t("hostPage.reconnect");
}

for (const language of ["en", "pt-BR"] as const) {
  describe(`the host page's Reconnect while it works (${language}, #5366)`, () => {
    test("a second press before the first has resolved runs nothing, and the button is busy", async () => {
      let calls = 0;
      let resolve = () => {};
      const name = await settings(language, () => {
        calls++;
        return new Promise<void>((done) => {
          resolve = done;
        });
      });
      const button = () => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
      expect(button()).not.toBeNull();
      await act(async () => {
        fireEvent.click(button() as HTMLElement);
        fireEvent.click(button() as HTMLElement);
      });
      expect({
        calls,
        busy: button()?.getAttribute("aria-busy"),
        disabled: button()?.disabled,
      }).toEqual({ calls: 1, busy: "true", disabled: true });
      // The call resolved: the button is ready again and a press runs it once more.
      await act(async () => resolve());
      expect(await settleMaybe(() => button()?.disabled === false, 1500)).toBe(true);
      await act(async () => {
        fireEvent.click(button() as HTMLElement);
      });
      expect(calls).toBe(2);
    });
  });
}
