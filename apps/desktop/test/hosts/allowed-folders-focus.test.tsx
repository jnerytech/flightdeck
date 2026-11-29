import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { AllowedFolders } = await import("../../src/features/hosts/allowed-folders.tsx");

afterEach(cleanup);

const WORDS = {
  en: { field: "Folder to allow", allow: "Add to allowed folders" },
  "pt-BR": { field: "Pasta a permitir", allow: "Adicionar às pastas permitidas" },
} as const;

/** The Add folder flow: type a folder, press Add, confirm; the host answers `answer`. */
async function addFolder(lang: "en" | "pt-BR", answer: boolean) {
  const w = WORDS[lang];
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.roster.allowRoot = async () => answer;
  const host = {
    id: "h",
    name: "alfa",
    url: "ws://10.0.0.2:1/v1/ws",
    status: "online",
    sessions: [],
  } as never;
  render(
    <TContext.Provider value={translator(lang)}>
      <AllowedFolders store={store} host={host} />
    </TContext.Provider>,
  );
  const field = screen.getByRole("textbox", { name: w.field }) as HTMLInputElement;
  fireEvent.change(field, { target: { value: "D:\\repos\\api" } });
  // A real press focuses the button first; the dialog gives the focus back to it when it closes.
  const add = screen.getByRole("button", { name: w.allow }) as HTMLButtonElement;
  add.focus();
  await act(async () => {
    fireEvent.click(add);
  });
  await act(async () => {
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: w.allow }));
  });
  // A browser drops the focus of a button that turns disabled; happy-dom keeps it, so the test blurs the button as it goes off.
  const button = screen.getByRole("button", { name: w.allow }) as HTMLButtonElement;
  if (button.disabled) button.blur();
  return { field, button };
}

describe.each(["en", "pt-BR"] as const)("allowed folders: focus after Add (%s)", (lang) => {
  test("the folder was allowed: the focus goes to the empty field, not to the page", async () => {
    const { field } = await addFolder(lang, true);
    expect({ onField: document.activeElement === field, value: field.value }).toEqual({
      onField: true,
      value: "",
    });
  });

  test("the host refused: the focus stays on Add with the folder still typed", async () => {
    const { field, button } = await addFolder(lang, false);
    expect({ onAdd: document.activeElement === button, value: field.value }).toEqual({
      onAdd: true,
      value: "D:\\repos\\api",
    });
  });
});
