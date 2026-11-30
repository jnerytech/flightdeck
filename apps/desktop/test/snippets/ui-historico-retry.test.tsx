import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { realTempDir } from "../../../../scripts/test/temp-dir.ts";
import { RequestError } from "../../src/features/hosts/host-connection.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { interceptWire } from "../fake-host.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";
import { snippetsHost } from "./ui-setup.ts";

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

const WORDS = {
  en: { open: "Import from the shell history", list: "Shell history", retry: "Try again" },
  "pt-BR": {
    open: "Importar do histórico do shell",
    list: "Histórico do shell",
    retry: "Tentar de novo",
  },
} as const;

/** Refuses the history read while `hooks.refuse` is set; the host answers it otherwise. */
async function open(language: "en" | "pt-BR") {
  const dir = realTempDir("fd-hist-retry-");
  const bash = join(dir, "bash_history");
  writeFileSync(bash, "git status\nbun test\n");
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  const h = await snippetsHost(cleanups, store, { snippets: { history: { bash } } });
  const hooks = { refuse: true, banners: 0 };
  render(<App store={store} />);
  await settle(() => screen.queryByRole("button", { name: "Snippets" }) !== null);
  await settle(() => store.getState().hosts[0]?.status === "online");
  interceptWire(store, h.hostId, (type, _payload, next) =>
    type === "snippets.importHistory" && hooks.refuse
      ? Promise.reject(new RequestError("bad_thing", "No room left"))
      : next(),
  );
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: "Snippets" }) as HTMLElement);
  });
  await uiIdle();
  const w = WORDS[language];
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: w.open }));
  });
  await settleMaybe(() => screen.queryByRole("alert") !== null, 1500);
  return { store, hooks, w };
}

/** The alert that holds the panel's own Try again; the host's refusal as a banner has none. */
const panelAlert = (retry: string) =>
  screen.queryAllByRole("alert").find((a) => within(a).queryByRole("button", { name: retry }));
const panelHasFocus = (list: string) => {
  const panel = screen.queryByRole("list", { name: list })?.parentElement;
  return panel?.contains(document.activeElement) === true;
};
const pressRetry = async (name: string) => {
  const target = screen.getByRole("button", { name });
  target.focus();
  await act(async () => {
    fireEvent.click(target);
  });
};

// Issue #5193: a refused history read says why and offers its own Try again.
describe.each(["en", "pt-BR"] as const)(
  "snippets-ui: history import, refused read (%s)",
  (language) => {
    test("a refused read says why in the panel and offers Try again", async () => {
      const d = await open(language);
      const alert = panelAlert(d.w.retry);
      expect(alert !== undefined, "the panel has no alert with Try again").toBe(true);
      expect(
        alert?.textContent?.includes("No room left"),
        `the panel says: ${alert?.textContent}`,
      ).toBe(true);
      expect(screen.queryAllByRole("alert"), "a banner repeats the refusal").toHaveLength(1);
    });

    test("Try again with a host that answers lists the candidates and keeps the focus in the panel", async () => {
      const d = await open(language);
      d.hooks.refuse = false;
      expect(screen.queryByRole("button", { name: d.w.retry }) !== null, "no Try again").toBe(true);
      await pressRetry(d.w.retry);
      await settleMaybe(() => screen.queryByRole("list", { name: d.w.list }) !== null, 2000);
      expect(screen.queryByRole("list", { name: d.w.list }) !== null, "no candidates").toBe(true);
      expect(screen.queryByRole("alert") === null, "the refusal stays").toBe(true);
      expect(panelHasFocus(d.w.list), `focus on ${document.activeElement?.tagName}`).toBe(true);
    });

    test("Try again refused again keeps the focus on the new Try again", async () => {
      const d = await open(language);
      expect(screen.queryByRole("button", { name: d.w.retry }) !== null, "no Try again").toBe(true);
      await pressRetry(d.w.retry);
      await settleMaybe(() => screen.queryByRole("alert") !== null, 1500);
      const now = document.activeElement as HTMLElement | null;
      expect(now?.textContent === d.w.retry, `focus on ${now?.tagName}: ${now?.textContent}`).toBe(
        true,
      );
    });
  },
);
