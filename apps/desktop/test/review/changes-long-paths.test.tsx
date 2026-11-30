import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { ChangesResult, PrComment } from "@flightdeck/protocol";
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
const { PrComments } = await import("../../src/features/review/pr-comments.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #5084: a path has no space to break at. At 360 px the line above the comment box, the line that
// says a file was reverted and the place of a PR comment ran past the screen; they wrap like the file row.
type Lang = "en" | "pt-BR";
const LONG = `packages/${"very-long-directory-name/".repeat(6)}file.generated.ts`;
const WORDS = {
  en: { line: `Comment on line 1 of ${LONG}`, revert: `Revert ${LONG}`, confirm: "Revert file" },
  "pt-BR": {
    line: `Comentar a linha 1 de ${LONG}`,
    revert: `Reverter ${LONG}`,
    confirm: "Reverter arquivo",
  },
} as const;

const CHANGES = {
  target: "session:c1",
  root: "/work/api",
  base: null,
  position: null,
  files: [
    {
      path: LONG,
      oldPath: null,
      status: "modified",
      additions: 1,
      deletions: 0,
      uncommitted: false,
      binary: false,
      hunks: [
        { header: "@@ -1 +1 @@", oldStart: 1, newStart: 1, lines: [{ op: "+", text: "new" }] },
      ],
    },
  ],
} as unknown as ChangesResult;

const COMMENT = {
  id: "k1",
  path: LONG,
  line: 3,
  author: "ana",
  authorAssociation: "MEMBER",
  authorIdentity: null,
  body: "rename this",
  resolved: false,
  kind: "inline",
} as PrComment;

const wraps = (el: Element | null) =>
  el?.classList.contains("wrap-anywhere") === true || el?.classList.contains("break-all") === true;

/** The Changes panel over a host that takes a revert, with the diff of the long path. */
async function opened(lang: Lang) {
  const store = {
    hostRequest: async () => ({ ok: true, data: CHANGES }),
    hostCommand: async (_host: string, type: string) => {
      if (type === "review.list") return { comments: [] };
      if (type === "changes.revert") {
        return { undoUntil: new Date(Date.now() + 30_000).toISOString() };
      }
      return null;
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
  expect(
    await settleMaybe(() => screen.queryByRole("button", { name: WORDS[lang].revert }) !== null),
  ).toBe(true);
}

describe("a long path wraps in the Changes tab (#5084)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: the place above the comment box wraps`, async () => {
      await opened(lang);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.line })));
      const place = screen.queryByText((text) => text.startsWith(`${LONG} ·`));
      expect(place).not.toBeNull();
      expect(wraps(place)).toBe(true);
    });

    test(`${lang}: the line that says a file was reverted wraps`, async () => {
      await opened(lang);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.revert })));
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.confirm })));
      expect(
        await settleMaybe(() => screen.queryByText((text) => text.startsWith(`${LONG} `)) !== null),
      ).toBe(true);
      expect(wraps(screen.queryByText((text) => text.startsWith(`${LONG} `)))).toBe(true);
    });

    test(`${lang}: the place of a PR comment wraps`, async () => {
      const store = {
        hostCommand: async () => ({ comments: [COMMENT] }),
        success: () => {},
      } as never;
      render(
        <TContext.Provider value={translator(lang)}>
          <PrComments store={store} hostId="h" cardId="c1" moment="m" />
        </TContext.Provider>,
      );
      expect(await settleMaybe(() => screen.queryByText(`${LONG}:3`) !== null)).toBe(true);
      expect(wraps(screen.queryByText(`${LONG}:3`))).toBe(true);
    });
  }
});
