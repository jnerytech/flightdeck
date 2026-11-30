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
const { ChangesPanel } = await import("../../src/features/review/changes-panel.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    line: "Comment on line 1 of src/a.ts",
    box: "Comment",
    add: "Add comment",
    send: "Send review (1)",
    revert: "Revert src/a.ts",
    confirm: "Revert file",
    undo: "Undo",
  },
  "pt-BR": {
    line: "Comentar a linha 1 de src/a.ts",
    box: "Comentário",
    add: "Adicionar comentário",
    send: "Enviar revisão (1)",
    revert: "Reverter src/a.ts",
    confirm: "Reverter arquivo",
    undo: "Desfazer",
  },
} as const;

const CHANGES = {
  target: "session:c1",
  root: "/work/api",
  base: null,
  position: null,
  files: [
    {
      path: "src/a.ts",
      oldPath: null,
      status: "modified",
      additions: 1,
      deletions: 0,
      uncommitted: false,
      binary: false,
      hunks: [
        {
          header: "@@ -1,1 +1,1 @@",
          oldStart: 1,
          newStart: 1,
          lines: [{ op: "+", text: "new" }],
        },
      ],
    },
  ],
} as unknown as ChangesResult;

const DRAFT = {
  id: "r1",
  target: "session:c1",
  path: "src/a.ts",
  side: "new",
  lineStart: 1,
  lineEnd: 1,
  quote: "new",
  body: "rename this",
  state: "draft",
  createdAt: "2026-11-29T10:00:00Z",
  sentAt: null,
  outdated: false,
};

/** The panel over a host that answers `review.add`, `review.send` and `changes.undoRevert` when the test says so. */
function opened(lang: Lang, drafts: boolean) {
  const asked: string[] = [];
  let holdList = false;
  const waiting: Array<{ type: string; resolve: (value: unknown) => void }> = [];
  const answers: Record<string, unknown> = {
    "review.add": DRAFT,
    "review.send": { via: "session", text: "" },
    "review.list": { comments: [] },
    "changes.undoRevert": { path: "src/a.ts" },
  };
  const store = {
    hostRequest: async () => ({ ok: true, data: CHANGES }),
    hostCommand: (_host: string, type: string) => {
      asked.push(type);
      if (type === "review.list" && !holdList) {
        return Promise.resolve({ comments: drafts ? [DRAFT] : [] });
      }
      if (type === "changes.revert") {
        return Promise.resolve({ undoUntil: new Date(Date.now() + 30_000).toISOString() });
      }
      return new Promise((resolve) => waiting.push({ type, resolve }));
    },
    ...hostlessState,
    watchChanges: () => () => {},
    system: { canOpenPaths: () => false, copyText: async () => {} },
    later: () => () => {},
    now: () => Date.now(),
    success: () => {},
  } as never;
  render(
    <TContext.Provider value={translator(lang)}>
      <ChangesPanel store={store} hostId="h" target="session:c1" />
    </TContext.Provider>,
  );
  return {
    count: (type: string) => asked.filter((t) => t === type).length,
    /** From now on `review.list` waits for `answer`, as a slow host does. */
    holdList: () => {
      holdList = true;
    },
    /** Answers what waits; `refuse`: the host takes none of it. */
    answer: async (refuse = false) => {
      await act(async () => {
        for (const w of waiting.splice(0)) w.resolve(refuse ? null : (answers[w.type] ?? null));
      });
    },
  };
}

/** Picks line 1 and types a comment, so the box and Add comment are there. */
async function typed(lang: Lang) {
  const w = WORDS[lang];
  expect(await settleMaybe(() => screen.queryByRole("button", { name: w.line }) !== null)).toBe(
    true,
  );
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.line })));
  const box = screen.getByRole("textbox", { name: w.box });
  await act(async () => void fireEvent.change(box, { target: { value: "rename this" } }));
  return box;
}

describe("a second press before the host answers sends nothing (#4770)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: Add comment pressed twice adds one comment, and the button is busy`, async () => {
      const host = opened(lang, false);
      await typed(lang);
      const add = screen.getByRole("button", { name: w.add });
      await act(async () => {
        fireEvent.click(add);
        fireEvent.click(add);
      });
      expect(host.count("review.add")).toBe(1);
      expect(add.getAttribute("aria-busy")).toBe("true");
      await host.answer();
    });

    test(`${lang}: Ctrl+Enter twice in the box adds one comment`, async () => {
      const host = opened(lang, false);
      const box = await typed(lang);
      await act(async () => {
        fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
        fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
      });
      expect(host.count("review.add")).toBe(1);
      await host.answer();
    });

    test(`${lang}: Ctrl+Enter and Esc that belong to an input-method composition add and close nothing (#5278)`, async () => {
      const host = opened(lang, false);
      const box = await typed(lang);
      await act(async () => {
        for (const flag of [{ isComposing: true }, { keyCode: 229 }]) {
          fireEvent.keyDown(box, { key: "Enter", ctrlKey: true, ...flag });
          fireEvent.keyDown(box, { key: "Escape", ...flag });
        }
      });
      expect({
        added: host.count("review.add"),
        open: screen.queryByRole("textbox", { name: w.box }) !== null,
      }).toEqual({ added: 0, open: true });
    });

    test(`${lang}: Send review pressed twice sends the review once, and the button is busy`, async () => {
      const host = opened(lang, true);
      expect(await settleMaybe(() => screen.queryByRole("button", { name: w.send }) !== null)).toBe(
        true,
      );
      const send = screen.getByRole("button", { name: w.send });
      await act(async () => {
        fireEvent.click(send);
        fireEvent.click(send);
      });
      expect(host.count("review.send")).toBe(1);
      expect(send.getAttribute("aria-busy")).toBe("true");
      await host.answer();
    });

    test(`${lang}: Undo pressed twice takes the revert back once`, async () => {
      const host = opened(lang, false);
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.revert }) !== null),
      ).toBe(true);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.revert })));
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.confirm })));
      expect(await settleMaybe(() => screen.queryByRole("button", { name: w.undo }) !== null)).toBe(
        true,
      );
      const undo = screen.getByRole("button", { name: w.undo });
      await act(async () => {
        fireEvent.click(undo);
        fireEvent.click(undo);
      });
      expect(host.count("changes.undoRevert")).toBe(1);
      await host.answer();
    });

    test(`${lang}: a comment typed while the list reloads after the last one can be added`, async () => {
      const host = opened(lang, false);
      await typed(lang);
      host.holdList();
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.add })));
      // The host took the comment; the list of drafts is still loading.
      await host.answer();
      await typed(lang);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.add })));
      expect(host.count("review.add")).toBe(2);
      await host.answer();
    });

    test(`${lang}: after a refusal Add comment can be pressed again`, async () => {
      const host = opened(lang, false);
      await typed(lang);
      const add = screen.getByRole("button", { name: w.add });
      await act(async () => void fireEvent.click(add));
      await host.answer(true);
      expect(await settleMaybe(() => add.getAttribute("aria-busy") === null)).toBe(true);
      await act(async () => void fireEvent.click(add));
      expect(host.count("review.add")).toBe(2);
      await host.answer();
    });
  }
});
