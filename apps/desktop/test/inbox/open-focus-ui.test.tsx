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

// Issue #4888: a row or Settings that opens a page closes the panel, and the focus went back to the bell
// instead of the page that opened. It goes to the page (its heading, or the Settings section asked for); any other close still returns to the bell.
type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    bell: /^Notifications/,
    row: /^(?!Mark).*Budget/,
    settings: "Notification settings",
    page: "Settings",
    section: "Notifications",
  },
  "pt-BR": {
    bell: /^Notificações/,
    row: /^(?!Marcar).*Orçamento/,
    settings: "Configurar notificações",
    page: "Configurações",
    section: "Notificações",
  },
} as const;
const TITLE = { en: "Budget", "pt-BR": "Orçamento" } as const;

async function openPanel(lang: Lang) {
  const phone = memoryPlatform(false, lang);
  const entries = [
    {
      id: "1",
      at: new Date().toISOString(),
      title: TITLE[lang],
      body: "alpha · 80%",
      route: { name: "settings" },
      read: false,
    },
  ];
  phone.items.set("flightdeck.inbox", JSON.stringify(entries));
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  render(<App store={store} />);
  expect(
    await settleMaybe(() => screen.queryByRole("button", { name: WORDS[lang].bell }) !== null),
  ).toBe(true);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: WORDS[lang].bell }));
  });
  expect(await settleMaybe(() => screen.queryByRole("dialog") !== null)).toBe(true);
}

/** What holds the focus: the heading's text when it is a page title, the bell as "bell", else the tag. */
const focused = () => {
  const el = document.activeElement;
  if (el?.getAttribute("data-slot") === "popover-trigger") return "bell";
  if (el?.getAttribute("data-slot") === "page-title") return el.textContent ?? "";
  return el?.tagName ?? "none";
};

describe.each(["en", "pt-BR"] as const)("focus after the panel closes (%s, #4888)", (lang) => {
  const w = WORDS[lang];

  test("a row that opens a screen leaves the focus on that screen's heading", async () => {
    await openPanel(lang);
    const row = screen.getByRole("button", { name: w.row });
    row.focus();
    await act(async () => void fireEvent.click(row));
    expect(await settleMaybe(() => focused() === w.page, 3000)).toBe(true);
  });

  test("Settings leaves the focus on the Notifications section of the Settings page", async () => {
    await openPanel(lang);
    const settings = screen.getByRole("button", { name: w.settings });
    settings.focus();
    await act(async () => void fireEvent.click(settings));
    expect(
      await settleMaybe(() => {
        const el = document.activeElement;
        return el?.tagName === "SECTION" && (el.textContent ?? "").startsWith(w.section);
      }, 3000),
    ).toBe(true);
  });

  test("Esc still returns the focus to the bell", async () => {
    await openPanel(lang);
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    });
    expect(await settleMaybe(() => screen.queryByRole("dialog") === null)).toBe(true);
    expect(await settleMaybe(() => focused() === "bell", 2000)).toBe(true);
  });
});
