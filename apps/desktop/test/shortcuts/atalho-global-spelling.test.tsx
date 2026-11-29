import { afterEach, describe, expect, test } from "bun:test";
import { chooseFromAccountMenu } from "../account/menu.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, uiIdle } from "../wait.ts";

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
    taken: "O atalho Ctrl+Alt+G não pôde ser registrado",
    format: "formato esperado: Modificadores+Tecla, por exemplo Ctrl+Alt+F",
  },
} as const;

/** The app on Settings, with an OS that refuses the keys in `refused` and takes the rest. */
async function opened(lang: "en" | "pt-BR", refused: string[] = [], hold?: Promise<void>) {
  const mem = memoryPlatform(false, lang);
  const registered: string[] = [];
  mem.platform.globalShortcut = {
    supported: true,
    register: async (accelerator) => {
      if (refused.includes(accelerator)) throw new Error("taken");
      if (hold && accelerator === "Ctrl+Alt+G") await hold;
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
      await settle(() => field().value === "Ctrl+Alt+G");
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

    test("text typed while a save is pending stays as typed when the save lands (#4917)", async () => {
      let release = () => {};
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { items } = await opened(lang, [], hold);
      await type("ctrl+alt+g");
      await press();
      await type("Ctrl+Alt+H");
      release();
      await settle(() => items.get(SHORTCUT_KEY) === "Ctrl+Alt+G");
      await uiIdle();
      expect(field().value).toBe("Ctrl+Alt+H");
    });

    test("the refusal notice of one key is gone when the next text fails the format check (#4918)", async () => {
      await opened(lang, ["Ctrl+Alt+G"]);
      await type("Ctrl+Alt+G");
      await press();
      await settle(() => notices().includes(w.taken));
      await type("Ctrl+Alt");
      await press();
      await settle(() => notices().includes(w.format));
      expect({
        formatShown: notices().includes(w.format),
        takenStill: notices().includes(w.taken),
      }).toEqual({ formatShown: true, takenStill: false });
    });
  });
}
