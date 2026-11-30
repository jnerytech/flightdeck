import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, waitFor, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const stores: Array<{ dispose(): void }> = [];
afterEach(() => {
  cleanup();
  for (const s of stores.splice(0)) s.dispose();
});

// Issue #5386: an empty Inbox opens on "Notification settings" (the other head buttons are off), so
// the panel's description says it is empty and what lands here; with rows it has none.
const WORDS = {
  en: { bell: /^Notifications/, empty: "No notifications.", clear: "Clear", title: "Budget" },
  "pt-BR": {
    bell: /^Notificações/,
    empty: "Nenhuma notificação.",
    clear: "Limpar",
    title: "Orçamento",
  },
} as const;

async function openPanel(lang: keyof typeof WORDS, rows: number) {
  const phone = memoryPlatform(false, lang);
  const entries = Array.from({ length: rows }, (_, i) => ({
    id: String(i + 1),
    at: new Date().toISOString(),
    title: WORDS[lang].title,
    body: "alpha · 80%",
    route: { name: "settings" },
    read: false,
  }));
  phone.items.set("flightdeck.inbox", JSON.stringify(entries));
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  render(<App store={store} />);
  const bell = await waitFor(() => {
    const found = screen.queryByRole("button", { name: WORDS[lang].bell });
    expect(found).not.toBeNull();
    return found as HTMLElement;
  });
  await act(async () => {
    fireEvent.click(bell);
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeNull());
}

/** What the panel's description reads, as a screen reader joins it. */
const described = () => {
  const dialog = screen.getByRole("dialog");
  const ids = (dialog.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
};

describe("inbox-empty-described-ui (#5386)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`an empty panel is described by its empty state (${lang})`, async () => {
      await openPanel(lang, 0);
      expect(described().includes(WORDS[lang].empty)).toBe(true);
    });

    test(`a panel with rows has no description (${lang})`, async () => {
      await openPanel(lang, 1);
      expect(described()).toBe("");
    });

    test(`a Clear that empties the list gives the panel its description (${lang})`, async () => {
      await openPanel(lang, 1);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: WORDS[lang].clear }));
      });
      expect(described().includes(WORDS[lang].empty)).toBe(true);
    });
  }
});
