import { afterEach, describe, expect, test } from "bun:test";
import { chooseFromAccountMenu } from "../account/menu.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { SHORTCUT_KEY } = await import("../../src/features/shortcuts/domain/shortcut.ts");
const { App } = await import("../../src/app/App.tsx");

afterEach(() => cleanup());

const WORDS = {
  en: {
    menu: "Settings",
    field: "Key combination",
    save: "Save shortcut",
    unchanged: "Nothing changed",
    taken: "The shortcut Ctrl+Alt+G could not be registered",
    format: "expected format: Modifiers+Key, for example Ctrl+Alt+F",
  },
  "pt-BR": {
    menu: "Configurações",
    field: "Combinação de teclas",
    save: "Salvar atalho",
    unchanged: "Nada mudou",
    taken: "Ctrl+Alt+G",
    format: "formato esperado: Modificadores+Tecla, por exemplo Ctrl+Alt+F",
  },
} as const;

/** The app on Settings, with an OS that refuses the keys in `refused` and takes the rest. */
async function opened(lang: "en" | "pt-BR", refused: string[] = []) {
  const mem = memoryPlatform(false, lang);
  const registered: string[] = [];
  mem.platform.globalShortcut = {
    supported: true,
    register: async (accelerator) => {
      if (refused.includes(accelerator)) throw new Error("taken");
      registered.push(accelerator);
    },
    unregister: async () => {},
  };
  const store = new AppStore(mem.platform);
  render(<App store={store} />);
  await settle(() => registered.length > 0);
  await chooseFromAccountMenu(WORDS[lang].menu);
  await settle(() => screen.queryByRole("textbox", { name: WORDS[lang].field }) !== null);
  return { items: mem.items };
}

for (const lang of ["en", "pt-BR"] as const) {
  const w = WORDS[lang];
  const field = () => screen.getByRole("textbox", { name: w.field }) as HTMLInputElement;
  const save = () => screen.getByRole("button", { name: w.save }) as HTMLButtonElement;
  const type = (value: string) =>
    act(async () => {
      fireEvent.change(field(), { target: { value } });
    });
  const press = () =>
    act(async () => {
      fireEvent.submit(field().closest("form") as HTMLFormElement);
    });
  const notices = () =>
    [...screen.queryAllByRole("status"), ...screen.queryAllByRole("alert")]
      .map((el) => el.textContent ?? "")
      .join(" | ");

  describe(`settings, global shortcut spelling and notices (${lang})`, () => {
    test("after a save the field shows the key as saved, and Save is off as unchanged (#4917)", async () => {
      const { items } = await opened(lang);
      await type("ctrl+alt+g");
      await press();
      await settle(() => items.get(SHORTCUT_KEY) === "Ctrl+Alt+G");
      await settleMaybe(() => field().value === "Ctrl+Alt+G", 500);
      expect({ shown: field().value, saveOff: save().disabled }).toEqual({
        shown: "Ctrl+Alt+G",
        saveOff: true,
      });
    });

    test("a spelling of the saved key counts as unchanged: Save is off and says why (#4917)", async () => {
      await opened(lang);
      await type("ctrl+alt+f");
      expect({
        saveOff: save().disabled,
        reason: screen.queryByText(w.unchanged) !== null,
      }).toEqual({ saveOff: true, reason: true });
    });

    test("the refusal notice of one key is gone when the next text fails the format check (#4918)", async () => {
      await opened(lang, ["Ctrl+Alt+G"]);
      await type("Ctrl+Alt+G");
      await press();
      const told = await settleMaybe(() => notices().includes(w.taken), 1000);
      await type("Ctrl+Alt");
      await press();
      await settleMaybe(() => notices().includes(w.format), 1000);
      expect({
        told,
        formatShown: notices().includes(w.format),
        takenStill: notices().includes(w.taken),
      }).toEqual({ told: true, formatShown: true, takenStill: false });
    });
  });
}
