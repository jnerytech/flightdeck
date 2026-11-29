import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const stores: Array<{ dispose(): void }> = [];
afterEach(() => {
  cleanup();
  for (const s of stores.splice(0)) s.dispose();
});

// Issue #4933: a row whose card is gone opens its pull request in the browser. When the system refuses to
// open it, the panel has closed and nothing said so: the rejection only reached the log. It is an error
// notice now, naming the link.
const URL = "https://git.test/acme/api/pull/7";
const WORDS = {
  en: {
    bell: /^Notifications/,
    row: /^(?!Mark).*Watched PR/,
    notice: `Could not open the link: ${URL}`,
  },
  "pt-BR": {
    bell: /^Notificações/,
    row: /^(?!Marcar).*PR em observação/,
    notice: `Não foi possível abrir o link: ${URL}`,
  },
} as const;

async function openRow(lang: "en" | "pt-BR", opener: (url: string) => Promise<void>) {
  const w = WORDS[lang];
  const phone = memoryPlatform(false, lang);
  phone.items.set(
    "flightdeck.inbox",
    JSON.stringify([
      {
        id: "9",
        at: new Date().toISOString(),
        title: lang === "en" ? "Watched PR" : "PR em observação",
        body: "alpha · A: failed",
        route: { name: "card", host: "h-gone", projectId: "p", cardId: "c" },
        fallbackUrl: URL,
        read: false,
      },
    ]),
  );
  (phone.platform as { openExternal(url: string): Promise<void> }).openExternal = opener;
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  render(<App store={store} />);
  expect(await settleMaybe(() => screen.queryByRole("button", { name: w.bell }) !== null)).toBe(
    true,
  );
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.bell })));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.row })));
  return store;
}

const noticeTexts = (store: InstanceType<typeof AppStore>) =>
  store.getState().notices.map((n) => n.text);

describe("a link the system refuses to open says so (#4933)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a rejected opener raises an error notice naming the link`, async () => {
      const store = await openRow(lang, () => Promise.reject(new Error("no browser")));
      expect(await settleMaybe(() => noticeTexts(store).includes(WORDS[lang].notice), 2000)).toBe(
        true,
      );
    });

    test(`${lang}: an opener that works raises no notice`, async () => {
      const opened: string[] = [];
      const store = await openRow(lang, async (url) => {
        opened.push(url);
      });
      await settleMaybe(() => false, 200);
      expect({ opened, notices: noticeTexts(store) }).toEqual({ opened: [URL], notices: [] });
    });
  }
});
