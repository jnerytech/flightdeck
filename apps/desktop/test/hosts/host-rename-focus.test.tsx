import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const {
  act,
  cleanup,
  fireEvent,
  render,
  within,
  waitFor: rtlWaitFor,
} = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});
const waitFor = <T,>(fn: () => T) => rtlWaitFor(fn, { timeout: 8000 });

async function setup() {
  const d = makeDaemon(cleanups, {});
  const server = d.listen(0, 20);
  const store = new AppStore(memoryPlatform().platform, { baseDelayMs: 10 });
  cleanups.push(() => store.dispose());
  render(<App store={store} />);
  await act(() => store.roster.add({ name: "pc", url: server.url, token: TOKEN }));
  await act(() => store.roster.add({ name: "wsl", url: server.url, token: TOKEN }));
  await waitFor(() => expect(screen.queryByLabelText("pc: online")).not.toBeNull());
}

const field = () => screen.queryByLabelText("Nome do host") as HTMLInputElement | null;
const press = (el: HTMLElement | null) =>
  act(async () => {
    expect(el).not.toBeNull();
    el?.focus();
    if (el) fireEvent.click(el);
  });
const type = (value: string) =>
  act(async () => {
    fireEvent.change(field() as HTMLInputElement, { target: { value } });
  });
/** True when `el` holds the focus: a boolean, so a failed check never prints a DOM node. */
const holds = (el: HTMLElement | null) => el !== null && document.activeElement === el;

async function openHostPage() {
  await setup();
  await press(screen.queryByRole("button", { name: "Abrir host pc" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "pc" })).not.toBeNull());
}

async function openFromMenu() {
  await setup();
  const trigger = await waitFor(() => screen.getByRole("button", { name: "Menu de pc" }));
  await act(async () => {
    trigger.focus();
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);
  });
  await press(await waitFor(() => screen.getByRole("menuitem", { name: "Renomear" })));
  await waitFor(() => expect(field()).not.toBeNull());
  return trigger;
}

describe("host-rename-focus: closing the Rename dialog gives the focus back (#4828)", () => {
  test("from the host page, Save name returns the focus to Renomear", async () => {
    await openHostPage();
    await press(screen.queryByRole("button", { name: "Renomear" }));
    await waitFor(() => expect(field()).not.toBeNull());
    await type("Notebook");
    await press(screen.queryByRole("button", { name: "Salvar nome" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Notebook" })).not.toBeNull());
    await waitFor(() =>
      expect(holds(screen.queryByRole("button", { name: "Renomear" }))).toBe(true),
    );
  }, 20_000);

  test("from the host page, Cancel returns the focus to Renomear", async () => {
    await openHostPage();
    await press(screen.queryByRole("button", { name: "Renomear" }));
    await waitFor(() => expect(field()).not.toBeNull());
    await press(screen.queryByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(field()).toBeNull());
    await waitFor(() =>
      expect(holds(screen.queryByRole("button", { name: "Renomear" }))).toBe(true),
    );
  }, 20_000);

  test("from the sidebar menu, Esc returns the focus to the host's menu button", async () => {
    const trigger = await openFromMenu();
    await act(async () => {
      fireEvent.keyDown(field() as HTMLElement, { key: "Escape" });
    });
    await waitFor(() => expect(field()).toBeNull());
    await waitFor(() => expect(holds(trigger)).toBe(true));
  }, 20_000);

  test("from the sidebar menu, Save name returns the focus to the host's menu button", async () => {
    const trigger = await openFromMenu();
    await type("Notebook");
    await press(screen.queryByRole("button", { name: "Salvar nome" }));
    await waitFor(() => expect(field()).toBeNull());
    await waitFor(() => expect(holds(trigger)).toBe(true));
  }, 20_000);
});
