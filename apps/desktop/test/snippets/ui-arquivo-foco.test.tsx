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
    open: "Import from a file",
    choose: "Snippets file (YAML or JSON)",
    found: "Snippets in the file",
    import: "Import from the file",
    imported: "Imported: 1",
  },
  "pt-BR": {
    nav: "Snippets",
    open: "Importar de arquivo",
    choose: "Arquivo de snippets (YAML ou JSON)",
    found: "Snippets do arquivo",
    import: "Importar do arquivo",
    imported: "Importados: 1",
  },
};

// The import from a file leaves the panel's list and its button once it is done (#4889).
describe.each(["en", "pt-BR"] as const)(
  "snippets-ui: import from a file and the focus (%s)",
  (language) => {
    test("after Import the focus is on the file field, which stays", async () => {
      const w = WORDS[language];
      const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
      cleanups.push(() => store.dispose());
      await snippetsHost(cleanups, store);
      render(<App store={store} />);
      await settle(() => screen.queryByRole("button", { name: w.nav }) !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: w.nav }) as HTMLElement);
      });
      await settle(() => screen.queryByRole("button", { name: w.open }) !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: w.open }) as HTMLElement);
      });
      const field = () => screen.queryByLabelText(w.choose) as HTMLInputElement | null;
      await act(async () => {
        fireEvent.change(field() as HTMLElement, {
          target: {
            files: [new File(["- name: eco\n  type: command\n  run: echo eco\n"], "snippets.yaml")],
          },
        });
      });
      await settle(() => screen.queryByRole("list", { name: w.found }) !== null);
      await uiIdle();
      const button = screen.queryByRole("button", { name: w.import }) as HTMLElement;
      // What a keyboard press does: the button holds the focus, then it is pressed.
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      await settle(() => screen.queryByText(w.imported) !== null);
      await settleMaybe(() => field() !== null && document.activeElement === field(), 1500);
      expect(
        field() !== null && document.activeElement === field(),
        `the focus is on ${document.activeElement?.tagName}`,
      ).toBe(true);
    });
  },
);
