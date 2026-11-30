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

// Issue #5083: when the first read of the diff is refused, Try again is the only control; the diff
// replaces it, and the keyboard focus fell to the page. It goes into the Changes region instead.
type Lang = "en" | "pt-BR";
const WORDS = {
  en: { retry: "Try again", region: "Changes", files: "Changed files" },
  "pt-BR": { retry: "Tentar de novo", region: "Mudanças", files: "Arquivos alterados" },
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
        { header: "@@ -1 +1 @@", oldStart: 1, newStart: 1, lines: [{ op: "+", text: "new" }] },
      ],
    },
  ],
} as unknown as ChangesResult;

const refused = { ok: false, code: "host_gone", message: "the host went away" } as const;

/** The panel whose first reads answer as `answers` say, then with the diff. */
async function opened(lang: Lang, answers: Array<"refused" | "ok">) {
  const queue = [...answers];
  const store = {
    hostRequest: async () => (queue.shift() === "refused" ? refused : { ok: true, data: CHANGES }),
    hostCommand: async (_host: string, type: string) =>
      type === "review.list" ? { comments: [] } : null,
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
    await settleMaybe(() => screen.queryByRole("button", { name: WORDS[lang].retry }) !== null),
  ).toBe(true);
}

/** Whether the focus is on a control inside the Changes region. */
const focusInRegion = (lang: Lang) =>
  screen.queryByRole("region", { name: WORDS[lang].region })?.contains(document.activeElement) ===
  true;

describe("after Try again on a refused first read the focus stays in the Changes tab (#5083)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: the diff arrives and the focus goes into the Changes region`, async () => {
      await opened(lang, ["refused", "ok"]);
      const retry = screen.getByRole("button", { name: w.retry });
      retry.focus();
      await act(async () => void fireEvent.click(retry));
      expect(await settleMaybe(() => screen.queryByRole("list", { name: w.files }) !== null)).toBe(
        true,
      );
      expect(await settleMaybe(() => focusInRegion(lang))).toBe(true);
    });

    test(`${lang}: the read is refused again and the focus stays on Try again`, async () => {
      await opened(lang, ["refused", "refused"]);
      const retry = screen.getByRole("button", { name: w.retry });
      retry.focus();
      await act(async () => void fireEvent.click(retry));
      expect(
        await settleMaybe(
          () =>
            document.activeElement?.textContent === w.retry && screen.queryByRole("alert") !== null,
        ),
      ).toBe(true);
    });
  }
});
