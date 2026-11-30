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

// Issue #5256: while Reload or Overwrite runs, the two and Save are busy and off, so a second press
// sends nothing and a reader hears the wait.
type Lang = "en" | "pt-BR";
const PATH = "src/a.ts";
const WORDS = {
  en: {
    field: `Text of ${PATH}`,
    save: "Save",
    reload: "Reload from disk",
    overwrite: "Overwrite with my version",
    conflict: "The file changed on disk after it was opened.",
  },
  "pt-BR": {
    field: `Texto de ${PATH}`,
    save: "Salvar",
    reload: "Recarregar do disco",
    overwrite: "Sobrescrever com a minha versão",
    conflict: "O arquivo mudou no disco depois de aberto.",
  },
} as const;

/**
 * The editor over a host whose first write is a conflict. After that, a read or a write waits for
 * the test (`hold`) until `answer` lets it go.
 */
async function atConflict(lang: Lang) {
  const sent: string[] = [];
  const waiting: Array<() => void> = [];
  let writes = 0;
  let reads = 0;
  let hold: "read" | "write" = "write";
  const gate = () => new Promise<void>((resolve) => waiting.push(resolve));
  const { store } = await fakeHostStore(
    {
      "file.read": onWire(async () => {
        reads += 1;
        sent.push("read");
        if (reads > 1 && hold === "read") await gate();
        return { text: "const total = a + b;\n", hash: `h${reads}` };
      }),
      "file.write": onWire(async () => {
        writes += 1;
        sent.push("write");
        if (writes === 1) return new RequestError("file_conflict", "changed");
        await gate();
        return { hash: "h9" };
      }),
    },
    { language: lang },
  );
  render(
    <TContext.Provider value={translator(lang)}>
      <FileEditor
        store={store}
        hostId="h"
        target="session:c1"
        path={PATH}
        onSaved={() => {}}
        onClose={() => {}}
      />
    </TContext.Provider>,
  );
  const w = WORDS[lang];
  expect(await settleMaybe(() => screen.queryByRole("textbox", { name: w.field }) !== null)).toBe(
    true,
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: w.save })));
  expect(await settleMaybe(() => screen.queryByText(w.conflict) !== null)).toBe(true);
  sent.length = 0;
  return {
    w,
    sent,
    /** The next requests the test holds are read ones (Reload) instead of writes (Overwrite). */
    holdReads: () => {
      hold = "read";
    },
    answer: async () => {
      await act(async () => {
        for (const release of waiting.splice(0)) release();
      });
    },
  };
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (name: string) =>
  act(async () => {
    const target = button(name);
    target?.focus();
    fireEvent.click(target as HTMLElement);
  });

for (const lang of ["en", "pt-BR"] as const) {
  describe(`file editor conflict choices in flight, ${lang} (#5256)`, () => {
    test("an Overwrite the host has not answered makes Reload, Overwrite and Save busy and off", async () => {
      const host = await atConflict(lang);
      await press(host.w.overwrite);
      expect(await settleMaybe(() => host.sent.includes("write"))).toBe(true);
      for (const name of [host.w.reload, host.w.overwrite, host.w.save]) {
        expect(button(name)?.getAttribute("aria-busy")).toBe("true");
        expect(button(name)?.disabled).toBe(true);
      }
      await host.answer();
      expect(await settleMaybe(() => screen.queryByText(host.w.conflict) === null)).toBe(true);
      expect(button(host.w.save)?.disabled).toBe(false);
    });

    test("Overwrite or Save pressed while an Overwrite runs sends nothing more", async () => {
      const host = await atConflict(lang);
      await press(host.w.overwrite);
      await settleMaybe(() => host.sent.includes("write"));
      const before = host.sent.length;
      await press(host.w.overwrite);
      await press(host.w.save);
      await settleMaybe(() => host.sent.length > before, 300);
      expect(host.sent.length).toBe(before);
    });

    test("Overwrite and Save pressed in one go send one write", async () => {
      const host = await atConflict(lang);
      const overwrite = button(host.w.overwrite) as HTMLElement;
      const save = button(host.w.save) as HTMLElement;
      // Both clicks land before React renders the disabled state.
      await act(async () => {
        fireEvent.click(overwrite);
        fireEvent.click(save);
      });
      await settleMaybe(() => host.sent.filter((type) => type === "write").length > 1, 300);
      expect(host.sent.filter((type) => type === "write").length).toBe(1);
    });

    test("Overwrite pressed while a Reload runs sends nothing", async () => {
      const host = await atConflict(lang);
      host.holdReads();
      await press(host.w.reload);
      await settleMaybe(() => host.sent.includes("read"));
      expect(button(host.w.reload)?.getAttribute("aria-busy")).toBe("true");
      const before = host.sent.length;
      await press(host.w.overwrite);
      await settleMaybe(() => host.sent.length > before, 300);
      expect(host.sent.length).toBe(before);
    });
  });
}
