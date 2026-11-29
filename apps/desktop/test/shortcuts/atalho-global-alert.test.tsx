import { afterEach, describe, expect, test } from "bun:test";
import { chooseFromAccountMenu } from "../account/menu.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

afterEach(() => cleanup());

const WORDS = {
  en: {
    menu: "Settings",
    field: "Key combination",
    save: "Save shortcut",
    taken: "could not be registered",
  },
  "pt-BR": {
    menu: "Configurações",
    field: "Combinação de teclas",
    save: "Salvar atalho",
    taken: "não pôde ser registrado",
  },
} as const;

for (const lang of ["en", "pt-BR"] as const) {
  const w = WORDS[lang];
  describe(`settings, a refused global shortcut (${lang})`, () => {
    test("the refusal of Save is announced as an alert, like the other Settings refusals (#4926)", async () => {
      const mem = memoryPlatform(false, lang);
      let boot = true;
      mem.platform.globalShortcut = {
        supported: true,
        register: async (accelerator) => {
          if (!boot && accelerator === "Ctrl+Alt+G") throw new Error("taken");
        },
        unregister: async () => {},
      };
      render(<App store={new AppStore(mem.platform)} />);
      await chooseFromAccountMenu(w.menu);
      await settle(() => screen.queryByRole("textbox", { name: w.field }) !== null);
      boot = false;
      await act(async () => {
        fireEvent.change(screen.getByRole("textbox", { name: w.field }), {
          target: { value: "Ctrl+Alt+G" },
        });
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.save }));
      });
      const shown = (role: "alert" | "status") =>
        screen.queryAllByRole(role).some((el) => (el.textContent ?? "").includes(w.taken));
      await settle(() => shown("alert") || shown("status"));
      expect(shown("alert")).toBe(true);
    });
  });
}
