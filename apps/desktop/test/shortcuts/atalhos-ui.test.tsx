import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { seedDemoHosts } from "../../src/demo/boot.ts";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

async function mount(language = "en") {
  // One host that never answers: with no host at all the app shows the add-host form instead.
  const mem = memoryPlatform(false, language);
  seedDemoHosts(mem.win.localStorage, mem.tokens, [
    { id: "h1", name: "alfa", url: "ws://127.0.0.1:1", token: "t" },
  ]);
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  render(<App store={store} />);
  await act(async () => {});
  const names = () => store.tabs.tabs.map((tab) => tab.router.current.name);
  const press = async (key: string, target: Element = document.body) => {
    await act(async () => void fireEvent.keyDown(target, { key }));
  };
  return { store, names, press };
}

const sheet = () => screen.queryByRole("dialog", { name: /Keyboard shortcuts|Atalhos de teclado/ });

describe("atalhos-ui: the ? sheet and the go-to chords", () => {
  test("? opens the sheet with the shortcuts by group, with the keys beside each", async () => {
    const { store, press } = await mount();
    expect(sheet()).toBeNull();
    await press("?");
    const open = within(sheet() as HTMLElement);
    expect(open.queryByRole("heading", { name: "Go to" })).not.toBeNull();
    expect(open.queryByText("Open the command palette")).not.toBeNull();
    expect(open.queryByText("Ctrl+K")).not.toBeNull();
    expect(open.queryByText("Go to Projects")).not.toBeNull();
    expect(open.queryByText("g p")).not.toBeNull();
    store.dispose();
  });

  // #4118: the keys answer only with the request focused, and never approve a high-risk one.
  test("the approve and deny rows are lower-case keys that name the focus and the high-risk hold, in both languages", async () => {
    const { store, press } = await mount();
    await press("?");
    const en = within(sheet() as HTMLElement);
    expect(en.queryAllByText(/with the request focused/i)).toHaveLength(2);
    expect(en.queryByText(/high risk: hold the button/i)).not.toBeNull();
    // The keys of each row, read inside the row, so another group's "a" or "n" cannot answer.
    const keysOf = (view: typeof en, label: RegExp) =>
      view.queryByText(label)?.closest(".shortcut-row")?.querySelector("dd")?.textContent;
    expect([keysOf(en, /approve it/), keysOf(en, /deny it/)]).toEqual(["a", "n"]);
    store.dispose();
    cleanup();
    const pt = await mount("pt-BR");
    await pt.press("?");
    const open = within(sheet() as HTMLElement);
    expect(open.queryAllByText(/com o pedido em foco/i)).toHaveLength(2);
    expect(open.queryByText(/risco alto: segure o botão/i)).not.toBeNull();
    expect([keysOf(open, /aprová-lo/), keysOf(open, /negá-lo/)]).toEqual(["a", "n"]);
    pt.store.dispose();
  });

  test("Escape pressed on the page, not inside the sheet, closes it; with it closed Escape opens nothing", async () => {
    const { store, press } = await mount();
    await press("Escape");
    expect(sheet()).toBeNull();
    await press("?");
    await press("Escape");
    expect(sheet()).toBeNull();
    store.dispose();
  });

  test("an Escape that commits a composition (keyCode 229) leaves the sheet open (#5269)", async () => {
    const { store, press } = await mount();
    await press("?");
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape", keyCode: 229 }));
    expect(sheet()).not.toBeNull();
    await press("Escape");
    expect(sheet()).toBeNull();
    store.dispose();
  });

  test("an Escape another handler already took (a working session's interrupt) does not close it", async () => {
    const { store, press } = await mount();
    await press("?");
    const taken = (e: Event) => e.preventDefault();
    document.body.addEventListener("keydown", taken);
    await press("Escape");
    document.body.removeEventListener("keydown", taken);
    expect(sheet()).not.toBeNull();
    store.dispose();
  });

  test("closing it does not take the focus from a field the person moved to meanwhile", async () => {
    const { store, press } = await mount();
    const card = document.createElement("button");
    const field = document.createElement("input");
    document.body.append(card, field);
    card.focus();
    await press("?", card);
    field.focus();
    await press("Escape", field);
    expect({ closed: sheet() === null, onField: document.activeElement === field }).toEqual({
      closed: true,
      onField: true,
    });
    card.remove();
    field.remove();
    store.dispose();
  });

  test("the close button closes it", async () => {
    const { store, press } = await mount();
    await press("?");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close the shortcuts" }));
    });
    expect(sheet()).toBeNull();
    store.dispose();
  });

  test("opening it moves the focus into it, so Escape and the keys reach it", async () => {
    const { store, press } = await mount();
    await press("?");
    expect(sheet()?.contains(document.activeElement)).toBe(true);
    store.dispose();
  });

  describe("the focus goes back to where the person was", () => {
    const place = () => {
      const card = document.createElement("button");
      card.textContent = "a card";
      document.body.append(card);
      card.focus();
      return card;
    };

    test("after Escape", async () => {
      const { store, press } = await mount();
      const card = place();
      await press("?", card);
      await press("Escape");
      expect(document.activeElement).toBe(card);
      card.remove();
      store.dispose();
    });

    test("after the close button", async () => {
      const { store, press } = await mount();
      const card = place();
      await press("?", card);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Close the shortcuts" }));
      });
      expect(document.activeElement).toBe(card);
      card.remove();
      store.dispose();
    });
  });

  describe("opened from a button, the focus goes back to that button", () => {
    const closeWithEscape = async (press: (key: string) => Promise<void>) => {
      expect(await settleMaybe(() => sheet() !== null, 1000)).toBe(true);
      await press("Escape");
      await settleMaybe(() => sheet() === null, 1000);
    };

    test("the Settings button", async () => {
      const { store, press } = await mount();
      await act(async () => {
        store.router.push({ name: "settings" });
      });
      const button = await screen.findByRole("button", { name: "Show the keyboard shortcuts" });
      button.focus();
      await act(async () => void fireEvent.click(button));
      await closeWithEscape(press);
      expect({ closed: sheet() === null, back: document.activeElement === button }).toEqual({
        closed: true,
        back: true,
      });
      store.dispose();
    });

    test("the account menu's Keyboard shortcuts item (characterization: Radix gives the focus back too)", async () => {
      const { store, press } = await mount();
      const trigger = document.querySelector<HTMLElement>("[data-slot='account-trigger']");
      trigger?.focus();
      await act(async () => {
        fireEvent.pointerDown(trigger as HTMLElement, { button: 0, ctrlKey: false });
      });
      const item = await screen.findByRole("menuitem", { name: "Keyboard shortcuts" });
      await act(async () => void fireEvent.click(item));
      await closeWithEscape(press);
      expect({ closed: sheet() === null, back: document.activeElement === trigger }).toEqual({
        closed: true,
        back: true,
      });
      store.dispose();
    });
  });

  test("it lists the palette's own keys", async () => {
    const { store, press } = await mount();
    await press("?");
    const open = within(sheet() as HTMLElement);
    const row = (label: string) => open.getByText(label).closest(".shortcut-row")?.textContent;
    expect({
      group: open.queryByRole("heading", { name: "Palette" }) !== null,
      recent: row("Open one of the recent entries"),
      actions: row("Show the chosen entry's actions"),
      history: row("Search the history (no entry chosen)"),
    }).toEqual({
      group: true,
      recent: "Open one of the recent entriesAlt+1…6",
      actions: "Show the chosen entry's actionsTab",
      history: "Search the history (no entry chosen)Enter",
    });
    store.dispose();
  });

  test("g then p opens the Projects overview; g then s the Sessions", async () => {
    const { store, names, press } = await mount();
    await press("g");
    await press("p");
    expect(names()).toEqual(["all-projects"]);
    await press("g");
    await press("s");
    expect(names()).toEqual(["hub"]);
    await press("g");
    await press("n");
    expect(names()).toEqual(["needs-you"]);
    store.dispose();
  });

  test("typing in a field never fires a chord or the sheet", async () => {
    const { store, names, press } = await mount();
    const field = document.createElement("input");
    document.body.append(field);
    await press("g", field);
    await press("p", field);
    await press("?", field);
    expect(names()).not.toContain("all-projects");
    expect(sheet()).toBeNull();
    field.remove();
    store.dispose();
  });

  test("in Portuguese the sheet and its labels follow the dictionary", async () => {
    const { store, press } = await mount("pt-BR");
    await press("?");
    const open = within(sheet() as HTMLElement);
    expect(open.queryByText("Ir para Projetos")).not.toBeNull();
    expect(open.queryByRole("heading", { name: "Ir para" })).not.toBeNull();
    expect(open.queryByRole("heading", { name: "Paleta" })).not.toBeNull();
    expect(open.queryByText("Abrir uma das entradas recentes")).not.toBeNull();
    store.dispose();
  });
});
