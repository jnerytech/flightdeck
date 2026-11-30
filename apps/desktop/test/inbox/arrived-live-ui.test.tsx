import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");

const stores: Array<{ dispose(): void }> = [];
afterEach(() => {
  cleanup();
  for (const s of stores.splice(0)) s.dispose();
});

/** An entry a previous run kept, unread, from before the bell was on the page. */
const KEPT = {
  id: "kept",
  at: new Date(Date.now() - 3_600_000).toISOString(),
  title: "Precisa de você",
  body: "wsl · Bash",
  subject: "Sessão antiga",
  host: "wsl",
  read: false,
};

async function setup(language: "en" | "pt-BR", kept: unknown[] = []) {
  const phone = memoryPlatform(false, language);
  if (kept.length > 0) phone.items.set("flightdeck.inbox", JSON.stringify(kept));
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  render(<App store={store} />);
  await settleMaybe(() => store.getState().inbox.length === kept.length, 1000);
  return { store, phone };
}

/** What the page's status line for new notifications says now ("" when it says nothing). */
const said = () => document.querySelector("[data-slot='inbox-arrived']")?.textContent ?? "";
const arrive = async (store: InstanceType<typeof AppStore>, ...titles: string[]) => {
  await act(async () => {
    for (const title of titles) store.inbox.notify({ title, body: "" });
  });
};

describe.each(["en", "pt-BR"] as const)(
  "a new notification is announced (#5433) in %s",
  (language) => {
    const t = translator(language);

    test("one entry that arrives names itself in a status line that is in the page", async () => {
      const { store } = await setup(language);
      await arrive(store, "Nova");
      const spoken = await settleMaybe(
        () => said() === t("inbox.arrived", { title: "Nova" }),
        1000,
      );
      expect(spoken).toBe(true);
    });

    test("entries that arrive together are counted", async () => {
      const { store } = await setup(language);
      await arrive(store, "Primeira", "Segunda");
      const spoken = await settleMaybe(() => said() === t("inbox.arrivedMany", { n: 2 }), 1000);
      expect(spoken).toBe(true);
    });

    test("an entry a previous run kept is not announced; only the new one is", async () => {
      const { store } = await setup(language, [KEPT]);
      expect(said()).toBe("");
      await arrive(store, "Nova");
      const spoken = await settleMaybe(
        () => said() === t("inbox.arrived", { title: "Nova" }),
        1000,
      );
      expect(spoken).toBe(true);
    });

    test("the same words twice in a row are said twice", async () => {
      const { store } = await setup(language);
      await arrive(store, "Nova");
      await settleMaybe(() => said() !== "", 1000);
      const first = said();
      await arrive(store, "Nova");
      const changed = await settleMaybe(() => said() !== first, 1000);
      expect(first !== "" && changed).toBe(true);
    });
    test("a Clear and its Undo bring entries back that were already heard: nothing new is said", async () => {
      const { store } = await setup(language);
      await arrive(store, "Nova");
      await settleMaybe(() => said() !== "", 1000);
      const before = said();
      const press = async (name: string) => {
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name }));
        });
      };
      await press(t("inbox.bellUnread", { n: 1 }));
      await press(t("inbox.clear"));
      await press(t("inbox.undoClear"));
      const unchanged = await settleMaybe(() => store.getState().inbox.length === 1, 1000);
      expect(unchanged && said() === before).toBe(true);
    });

    test("entries the storage hands over after the bell is on the page are not announced", async () => {
      const { store, phone } = await setup(language);
      phone.items.set("flightdeck.inbox", JSON.stringify([KEPT]));
      await act(async () => {
        store.inbox.load();
      });
      const loaded = await settleMaybe(() => store.getState().inbox.length === 1, 1000);
      expect(loaded && said() === "").toBe(true);
    });
  },
);
