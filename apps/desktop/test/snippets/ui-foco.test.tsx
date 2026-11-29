import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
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
  en: {
    nav: "Snippets",
    create: "New snippet",
    editEco: "Edit eco",
    name: "Name",
    save: "Save snippet",
    cancel: "Cancel",
  },
  "pt-BR": {
    nav: "Snippets",
    create: "Novo snippet",
    editEco: "Editar eco",
    name: "Nome",
    save: "Salvar snippet",
    cancel: "Cancelar",
  },
};

async function open(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  const h = await snippetsHost(cleanups, store);
  await h.save({ name: "eco", type: "command", run: "echo eco" });
  render(<App store={store} />);
  const w = WORDS[language];
  await settle(() => screen.queryByRole("button", { name: w.nav }) !== null);
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: w.nav }) as HTMLElement);
  });
  await settle(() => screen.queryByRole("button", { name: w.editEco }) !== null);
  await uiIdle();
  return w;
}

/** What a keyboard press does: the control holds the focus, then it is pressed. */
const press = async (button: HTMLElement) => {
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
  await uiIdle();
};
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLElement;
/** Waits for the focus to reach `el`: it may land a moment after the editor goes. */
const focusOn = (el: () => Element | null) =>
  settleMaybe(() => el() !== null && document.activeElement === el(), 1500);

// Issue #4874: the inline editor takes the button that opened it and the button that closes it.
describe.each(["en", "pt-BR"] as const)("snippets-ui: focus around the editor (%s)", (language) => {
  test("New snippet puts the focus on the Name field, and Cancel puts it back on New snippet", async () => {
    const w = await open(language);
    await press(button(w.create));
    const name = () => screen.queryByLabelText(w.name);
    await focusOn(name);
    expect(
      name() !== null && document.activeElement === name(),
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
    await press(button(w.cancel));
    await focusOn(() => button(w.create));
    expect(
      document.activeElement === button(w.create),
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
  });

  test("Edit puts the focus on the Name field, and Save puts it back on that row's Edit", async () => {
    const w = await open(language);
    await press(button(w.editEco));
    const name = () => screen.queryByLabelText(w.name);
    await focusOn(name);
    expect(
      document.activeElement === name(),
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
    await act(async () => {
      fireEvent.change(name() as HTMLElement, { target: { value: "eco2" } });
    });
    await press(button(w.save));
    await settle(() => screen.queryByLabelText(w.name) === null);
    const edit2 = () => screen.queryByRole("button", { name: w.editEco.replace("eco", "eco2") });
    await focusOn(edit2);
    expect(
      edit2() !== null && document.activeElement === edit2(),
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
  });
});
