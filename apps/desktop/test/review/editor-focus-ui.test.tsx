import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore, onWire } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");
const { FileEditor } = await import("../../src/features/review/file-editor.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const LONG =
  "packages/some-long-folder-name/another-long-folder-name/a-very-long-file-name.test.ts";
const WORDS = {
  en: {
    field: `Text of ${LONG}`,
    title: `Edit ${LONG}`,
    save: "Save",
    reload: "Reload from disk",
    overwrite: "Overwrite with my version",
    conflict: "The file changed on disk after it was opened.",
  },
  "pt-BR": {
    field: `Texto de ${LONG}`,
    title: `Editar ${LONG}`,
    save: "Salvar",
    reload: "Recarregar do disco",
    overwrite: "Sobrescrever com a minha versão",
    conflict: "O arquivo mudou no disco depois de aberto.",
  },
} as const;

/** The editor of a long path, over a host that reads one file and answers each write with `write`. */
async function opened(lang: Lang, write: (payload: unknown) => Promise<unknown>) {
  const { store, calls } = await fakeHostStore(
    {
      "file.read": onWire(async () => ({ text: "const total = a + b;\n", hash: "h1" })),
      "file.write": onWire(write),
    },
    { language: lang },
  );
  render(
    <TContext.Provider value={translator(lang)}>
      <FileEditor
        store={store}
        hostId="h"
        target="session:c1"
        path={LONG}
        onSaved={() => {}}
        onClose={() => {}}
      />
    </TContext.Provider>,
  );
  const words = WORDS[lang];
  const field = () => screen.queryByRole("textbox", { name: words.field });
  expect(await settleMaybe(() => field() !== null)).toBe(true);
  const focused = () => field() !== null && document.activeElement === field();
  return { calls, words, field, focused };
}

/** The button, focused first (a click does not move the focus) and then pressed. */
const press = (button: HTMLElement) =>
  act(async () => {
    button.focus();
    fireEvent.click(button);
  });

for (const lang of ["en", "pt-BR"] as const) {
  describe(`file editor focus, ${lang} (#4921)`, () => {
    test("the text takes the focus once the file is read", async () => {
      const { focused } = await opened(lang, async () => ({ hash: "h2" }));
      await settleMaybe(focused, 1500);
      expect(focused(), `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    });

    for (const choice of ["reload", "overwrite"] as const) {
      test(`${choice} from the conflict choices puts the focus back in the text`, async () => {
        let writes = 0;
        const { words, focused } = await opened(lang, async () => {
          writes += 1;
          return writes === 1 ? new RequestError("file_conflict", "changed") : { hash: "h3" };
        });
        await press(screen.getByRole("button", { name: words.save }));
        expect(await settleMaybe(() => screen.queryByText(words.conflict) !== null)).toBe(true);
        await press(screen.getByRole("button", { name: words[choice] }));
        expect(await settleMaybe(() => screen.queryByText(words.conflict) === null)).toBe(true);
        await settleMaybe(focused, 1500);
        expect(focused(), `the focus is on ${document.activeElement?.tagName}`).toBe(true);
      });
    }
  });

  describe(`file editor Save twice, ${lang} (#4922)`, () => {
    test("two presses in one event send one write and show no conflict", async () => {
      let release: (answer: unknown) => void = () => {};
      let sent = 0;
      const { words } = await opened(lang, () => {
        sent += 1;
        return new Promise<unknown>((resolve) => {
          release = resolve;
        });
      });
      const save = screen.getByRole("button", { name: words.save });
      await act(async () => {
        fireEvent.click(save);
        fireEvent.click(save);
      });
      await settleMaybe(() => sent > 1, 300);
      expect(sent).toBe(1);
      await act(async () => {
        release({ hash: "h2" });
      });
      expect(screen.queryByText(words.conflict) === null).toBe(true);
    });
  });

  describe(`file editor title, ${lang} (#4923)`, () => {
    test("a long path breaks inside the title", async () => {
      const { words } = await opened(lang, async () => ({ hash: "h2" }));
      const title = screen.queryByText(words.title);
      expect(title).not.toBeNull();
      const rule = /wrap-anywhere|break-all|break-words/;
      expect(rule.test(title?.className ?? ""), `title class: ${title?.className}`).toBe(true);
    });
  });
}
