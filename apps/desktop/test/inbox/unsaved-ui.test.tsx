import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within, waitFor } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const stores: Array<{ dispose(): void }> = [];
afterEach(() => {
  cleanup();
  for (const s of stores.splice(0)) s.dispose();
});

const entry = (id: string, subject: string) => ({
  id,
  at: new Date().toISOString(),
  title: "Needs you",
  body: "alfa · AskUserQuestion",
  subject,
  host: "alfa",
  ask: "Question: which database?",
  read: false,
});

const WORDS = {
  en: { bell: /^Notifications/, markRead: /^Mark Session A as read$/, unsaved: /Not saved/ },
  "pt-BR": {
    bell: /^Notificações/,
    markRead: /^Marcar Session A como lida$/,
    unsaved: /Não salvo/,
  },
} as const;

async function setup(language: "en" | "pt-BR") {
  const phone = memoryPlatform(false, language);
  phone.items.set("flightdeck.inbox", JSON.stringify([entry("1", "Session A")]));
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  render(<App store={store} />);
  await waitFor(() => expect(store.getState().inbox).toHaveLength(1));
  const words = WORDS[language];
  await waitFor(() => expect(screen.queryByRole("button", { name: words.bell })).not.toBeNull());
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: words.bell }));
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeNull());
  return { phone, words };
}

const panel = () => screen.getByRole("dialog");

describe("inbox-unsaved-ui: a change the storage refuses is said in the panel (#5352)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: a mark the storage refuses says the notifications last until the app closes`, async () => {
      const { phone, words } = await setup(language);
      expect(within(panel()).queryByText(words.unsaved)).toBeNull();
      phone.platform.storage.setItem = () => {
        throw new Error("QuotaExceededError");
      };
      await act(async () => {
        fireEvent.click(within(panel()).getByRole("button", { name: words.markRead }));
      });
      await waitFor(() => expect(within(panel()).queryByText(words.unsaved) !== null).toBe(true));
    });

    test(`${language}: a storage that keeps the change says nothing`, async () => {
      const { words } = await setup(language);
      await act(async () => {
        fireEvent.click(within(panel()).getByRole("button", { name: words.markRead }));
      });
      expect(within(panel()).queryByText(words.unsaved)).toBeNull();
    });

    test(`${language}: the line goes when a later change is kept`, async () => {
      const { phone, words } = await setup(language);
      const keep = phone.platform.storage.setItem.bind(phone.platform.storage);
      phone.platform.storage.setItem = () => {
        throw new Error("QuotaExceededError");
      };
      await act(async () => {
        fireEvent.click(within(panel()).getByRole("button", { name: words.markRead }));
      });
      await waitFor(() => expect(within(panel()).queryByText(words.unsaved) !== null).toBe(true));
      phone.platform.storage.setItem = keep;
      await act(async () => {
        fireEvent.click(
          within(panel()).getByRole("button", {
            name: /^(Mark|Marcar) Session A (as unread|como não lida)$/,
          }),
        );
      });
      await waitFor(() => expect(within(panel()).queryByText(words.unsaved) === null).toBe(true));
    });
  }
});
