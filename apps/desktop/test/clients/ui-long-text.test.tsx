import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { CLIENTS_KEY } from "../../src/features/clients/domain/clients.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, TOKEN } from "../fixtures.ts";
import { legacyDaemon } from "../legacy-daemon.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

/**
 * A pattern or a project key with no space has nowhere to break: a row that truncates it shows an
 * ellipsis the person cannot read past, a row that wraps shows it whole (#4343, #5153). happy-dom has
 * no layout, so the test reads the row title's classes.
 */
const LONG = "a".repeat(80);
const KEY = `github.com/${LONG}/api`;
const wraps = (row: Element | null | undefined) => {
  const classes = row?.querySelector("[data-row-title]")?.getAttribute("class") ?? "";
  return /\bbreak-words\b/.test(classes) && !/\btruncate\b/.test(classes);
};

async function open(language: "en" | "pt-BR") {
  const platform = memoryPlatform(false, language);
  platform.items.set(
    CLIENTS_KEY,
    JSON.stringify({
      v: 1,
      clients: [
        {
          id: "acme",
          name: "acme",
          color: "indigo",
          rules: [],
          defaults: { vaultScope: false },
        },
      ],
      overrides: { [KEY]: "acme" },
    }),
  );
  const store = new AppStore(platform.platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  render(<App store={store} />);
  const daemon = legacyDaemon(cleanups);
  daemon.hub.managed = [
    {
      id: "s1",
      name: null,
      cwd: "/r/s1",
      status: "idle",
      permissionMode: "default",
      model: null,
      claudeSessionId: null,
      lastSeq: 0,
      createdAt: "2026-10-30T10:00:00.000Z",
      updatedAt: "2026-10-30T11:00:00.000Z",
      projectKey: `github.com/${LONG}/web`,
    },
  ];
  await act(() => store.roster.add({ name: "alfa", url: daemon.url, token: TOKEN }));
  await settle(() => store.getState().hosts[0]?.hostInfo != null);
  await settle(() => store.getState().hub[store.getState().hosts[0]?.id ?? ""] !== undefined);
  await act(async () => store.router.push({ name: "clients" }));
  await settle(
    () => screen.queryByRole("heading", { name: store.i18n.t("clients.title") }) !== null,
  );
  return store;
}

for (const language of ["en", "pt-BR"] as const) {
  describe(`clients-ui: a long unbroken text is read whole (${language})`, () => {
    test("a suggestion's pattern and a pinned project's key wrap instead of ending in an ellipsis (#5153)", async () => {
      const store = await open(language);
      const t = store.i18n.t;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: t("clients.suggestButton") }));
      });
      await settle(
        () => screen.queryByRole("list", { name: t("clients.suggestionsList") }) !== null,
      );
      const suggestion = screen
        .getByRole("list", { name: t("clients.suggestionsList") })
        .querySelector("li");
      const pinned = screen
        .getByRole("list", { name: t("clients.pinnedTitle") })
        .querySelector("li");
      expect({ suggestion: wraps(suggestion), pinned: wraps(pinned) }).toEqual({
        suggestion: true,
        pinned: true,
      });
    });

    test("the button that carries a long owner's name wraps its label (#5308)", async () => {
      const store = await open(language);
      const t = store.i18n.t;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: t("clients.suggestButton") }));
      });
      await settle(
        () => screen.queryByRole("list", { name: t("clients.suggestionsList") }) !== null,
      );
      const button = screen
        .getByRole("list", { name: t("clients.suggestionsList") })
        .querySelector("button");
      expect(/\bwrap-button\b/.test(button?.getAttribute("class") ?? "")).toBe(true);
    });
  });
}
