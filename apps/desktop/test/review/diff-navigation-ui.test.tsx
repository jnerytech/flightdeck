import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { ChangesResult } from "@flightdeck/protocol";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { hostlessState } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { DiffView } = await import("../../src/features/review/diff-view.tsx");
const { ChangesPanel } = await import("../../src/features/review/changes-panel.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";

const LONG = `packages/${"very-long-directory-name/".repeat(6)}file.generated.ts`;
const HEADER = `@@ -1,3 +1,3 @@ export function ${"averyveryverylongfunctionname".repeat(4)}`;

const file = (path: string, over: Record<string, unknown> = {}) => ({
  path,
  oldPath: null,
  status: "modified",
  additions: 1,
  deletions: 1,
  uncommitted: false,
  binary: false,
  hunks: [
    {
      header: HEADER,
      oldStart: 1,
      newStart: 1,
      lines: [
        { op: "-", text: "old" },
        { op: "+", text: "new" },
      ],
    },
  ],
  ...over,
});

const WORDS = {
  en: {
    table: (path: string) => `Changes in ${path}`,
    tableUncommitted: (path: string) => `Changes in ${path} (not committed)`,
    show: (path: string) => `Show the diff of ${path}`,
    showUncommitted: (path: string) => `Show the diff of ${path} (not committed)`,
    mark: "not committed",
  },
  "pt-BR": {
    table: (path: string) => `Alterações em ${path}`,
    tableUncommitted: (path: string) => `Alterações em ${path} (não commitado)`,
    show: (path: string) => `Mostrar o diff de ${path}`,
    showUncommitted: (path: string) => `Mostrar o diff de ${path} (não commitado)`,
    mark: "não commitado",
  },
} as const;

const view = (lang: Lang, files: unknown[], anchor = "a") => (
  <TContext.Provider value={translator(lang)}>
    <DiffView
      files={files as never}
      mode="unified"
      selection={null}
      composer={null}
      anchor={anchor}
    />
  </TContext.Provider>
);

const hasClass = (el: Element | null, name: string) => el?.classList.contains(name) === true;

// #4624: a long path or hunk header wraps inside the column instead of running past its edge.
describe("a long path and a long hunk header wrap inside the diff (#4624)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the file's heading and the hunk line wrap, as the code lines do`, () => {
      render(view(lang, [file(LONG)]));
      const heading = screen.queryByRole("heading", { level: 4 });
      expect(heading).not.toBeNull();
      expect(hasClass(heading, "break-all")).toBe(true);
      expect(hasClass(heading, "min-w-0")).toBe(true);
      const hunk = screen.queryByText(HEADER);
      expect(hunk).not.toBeNull();
      expect(hasClass(hunk, "break-all")).toBe(true);
      expect(hasClass(hunk, "whitespace-pre-wrap")).toBe(true);
    });
  }
});

// #4625: the committed and the not committed diff of one path tell themselves apart.
describe("two diffs of one path can be told apart (#4625)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];
    test(`${lang}: the not committed heading carries the mark and its table says so`, () => {
      render(view(lang, [file("src/a.ts"), file("src/a.ts", { uncommitted: true })]));
      const headings = screen.queryAllByRole("heading", { level: 4 });
      expect(headings).toHaveLength(2);
      expect(headings[0]?.textContent?.includes(w.mark)).toBe(false);
      expect(headings[1]?.textContent?.includes(w.mark)).toBe(true);
      expect(screen.queryByRole("table", { name: w.table("src/a.ts") })).not.toBeNull();
      expect(screen.queryByRole("table", { name: w.tableUncommitted("src/a.ts") })).not.toBeNull();
    });
  }
});

const CHANGES = {
  target: "session:c1",
  root: "/work/api",
  base: null,
  position: null,
  files: [
    file("src/a.ts"),
    file("src/b.ts"),
    file("src/b.ts", { uncommitted: true }),
    file("assets/logo.png", { binary: true, hunks: [] }),
  ],
} as unknown as ChangesResult;

const panelStore = () =>
  ({
    hostRequest: async () => ({ ok: true, data: CHANGES }),
    hostCommand: async (_host: string, type: string) =>
      type === "review.list" ? { comments: [] } : null,
    ...hostlessState,
    watchChanges: () => () => {},
    system: { canOpenPaths: () => false, copyText: async () => {} },
    later: () => () => {},
    now: () => Date.now(),
    success: () => {},
  }) as never;

/** The heading the focus is on, as a pair of booleans a failed wait can print. */
const focusedHeading = (path: string, mark: boolean, lang: Lang) => {
  const el = document.activeElement;
  return (
    el?.tagName === "H4" &&
    el.textContent?.startsWith(path) === true &&
    el.textContent.includes(WORDS[lang].mark) === mark
  );
};

// #4626: a path in the list leads to its diff.
describe("a file in the list leads to its diff (#4626)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];
    async function opened() {
      render(
        <TContext.Provider value={translator(lang)}>
          <ChangesPanel store={panelStore()} hostId="h" target="session:c1" />
        </TContext.Provider>,
      );
      expect(
        await settleMaybe(
          () => screen.queryByRole("button", { name: w.show("src/a.ts") }) !== null,
        ),
      ).toBe(true);
    }

    test(`${lang}: activating a path moves the focus to that file's heading`, async () => {
      await opened();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.show("src/a.ts") }));
      });
      expect(focusedHeading("src/a.ts", false, lang)).toBe(true);
    });

    test(`${lang}: a path listed twice leads to the diff of its own row`, async () => {
      await opened();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.showUncommitted("src/b.ts") }));
      });
      expect(focusedHeading("src/b.ts", true, lang)).toBe(true);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.show("src/b.ts") }));
      });
      expect(focusedHeading("src/b.ts", false, lang)).toBe(true);
    });

    test(`${lang}: a binary file has a heading to land on`, async () => {
      await opened();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.show("assets/logo.png") }));
      });
      expect(focusedHeading("assets/logo.png", false, lang)).toBe(true);
    });
  }
});
