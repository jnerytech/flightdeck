import { afterEach, describe, expect, test } from "bun:test";
import type { ChangesUpdated, DiffFile } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FileExplorer } = await import("../../src/features/files/file-explorer.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const readme = (): DiffFile => ({
  path: "README.md",
  oldPath: null,
  status: "modified",
  additions: 1,
  deletions: 0,
  uncommitted: true,
  binary: false,
  hunks: [{ header: "@@ -1,0 +1 @@", lines: [{ op: "+" as const, text: "an edit" }] }],
});

/** A host whose README is changed at first; `push` sends the diff the session has now. */
function host() {
  let live: ((update: ChangesUpdated) => void) | null = null;
  const store = {
    hostRequest: async (_host: string, type: string, payload: { path?: string }) => {
      if (type === "file.list") {
        const entries = [{ name: "README.md", kind: "file" as const }];
        return { ok: true, data: { dir: "", entries, truncated: false } };
      }
      if (type === "file.read") {
        return { ok: true, data: { path: payload.path, text: "one\n", hash: "h", size: 4 } };
      }
      return {
        ok: true,
        data: { target: "session:abc", root: "/r", base: null, files: [readme()] },
      };
    },
    system: { canOpenPaths: () => false },
    watchChanges: (_host: string, _target: string, listener: (update: ChangesUpdated) => void) => {
      live = listener;
      return () => {};
    },
  } as unknown as AppStore;
  const push = async (files: DiffFile[]) => {
    await act(async () => {
      live?.({
        type: "changes.updated",
        target: "session:abc",
        position: null,
        root: "/r",
        base: null,
        files,
      });
    });
    await uiIdle();
  };
  return { store, push };
}

const press = async (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    button?.focus();
    if (button) fireEvent.click(button);
  });
  await uiIdle();
};

const WORDS = {
  en: { open: "README.md", changes: "Show changes", file: "Show the file" },
  "pt-BR": { open: "README.md", changes: "Mostrar mudanças", file: "Mostrar o arquivo" },
} as const;

async function show(lang: "en" | "pt-BR") {
  const { store, push } = host();
  render(
    <TContext.Provider value={translator(lang)}>
      <FileExplorer store={store} hostId="h" target="session:abc" />
    </TContext.Provider>,
  );
  await uiIdle();
  await press(WORDS[lang].open);
  return { push, words: WORDS[lang] };
}

const viewer = () => screen.queryByRole("region", { name: /README\.md/ });
const inViewer = () => viewer()?.contains(document.activeElement) ?? false;

// #5142: the diff went away under the pressed button: the focus was lost and the mode was kept.
describe("a file viewer whose diff goes away keeps the focus and forgets the diff mode (#5142)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the focus stays inside the viewer when the diff goes away`, async () => {
      const { push, words } = await show(lang);
      await press(words.changes);
      expect(screen.queryByRole("button", { name: words.file })).not.toBeNull();
      await push([]);
      expect(screen.queryByRole("button", { name: words.file }) === null).toBe(true);
      expect(inViewer(), `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    });

    test(`${lang}: a later change of the file shows the file until Show changes is pressed again`, async () => {
      const { push, words } = await show(lang);
      await press(words.changes);
      await push([]);
      await push([readme()]);
      expect(screen.queryByRole("button", { name: words.changes }) !== null).toBe(true);
      expect(document.querySelector("[data-follow]") === null).toBe(true);
    });

    test(`${lang}: a diff that goes away while the focus is elsewhere does not move it`, async () => {
      const { push, words } = await show(lang);
      await press(words.changes);
      const outside = document.createElement("button");
      document.body.append(outside);
      outside.focus();
      await push([]);
      expect(document.activeElement === outside).toBe(true);
      outside.remove();
    });
  }
});
