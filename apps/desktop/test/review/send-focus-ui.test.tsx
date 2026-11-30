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

// Issue #5247: once the host takes the review, Send review (and its twin) leave the page with the
// focus on them. The focus goes to the list of comments, as it does after a removed draft.
type Lang = "en" | "pt-BR";
const WORDS = {
  en: { send: "Send review (1)", refresh: "Refresh" },
  "pt-BR": { send: "Enviar revisão (1)", refresh: "Atualizar" },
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
  createdAt: "2026-11-30T10:00:00Z",
  sentAt: null,
  outdated: false,
};

/** The panel over a host with one draft; `review.send` waits until the test answers it. */
function opened(lang: Lang) {
  let sent = false;
  const waiting: Array<(value: unknown) => void> = [];
  const store = {
    hostRequest: async () => ({ ok: true, data: CHANGES }),
    hostCommand: (_host: string, type: string) => {
      if (type === "review.list") {
        const state = sent ? "sent" : "draft";
        return Promise.resolve({ comments: [{ ...DRAFT, state }] });
      }
      if (type === "review.send") return new Promise((resolve) => waiting.push(resolve));
      return Promise.resolve(null);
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
    /** The host answers the send: it takes the review, or refuses it. */
    answer: async (take: boolean) => {
      await act(async () => {
        sent = take;
        for (const resolve of waiting.splice(0))
          resolve(take ? { via: "session", text: "" } : null);
      });
    },
  };
}

/** Opens the panel, focuses Send review as a keyboard user would and presses it. */
async function pressed(lang: Lang) {
  const w = WORDS[lang];
  const host = opened(lang);
  expect(await settleMaybe(() => screen.queryByRole("button", { name: w.send }) !== null)).toBe(
    true,
  );
  const send = screen.getByRole("button", { name: w.send });
  await act(async () => {
    send.focus();
    fireEvent.click(send);
  });
  return { host, send };
}

const onList = () => {
  const list = document.querySelector("[data-review-list]");
  return list !== null && document.activeElement === list;
};

for (const lang of ["en", "pt-BR"] as const) {
  const w = WORDS[lang];
  describe(`after Send review (${lang}, #5247)`, () => {
    test("a review the host took leaves the focus on the list of comments", async () => {
      const { host } = await pressed(lang);
      await host.answer(true);
      expect(await settleMaybe(() => screen.queryByRole("button", { name: w.send }) === null)).toBe(
        true,
      );
      expect(await settleMaybe(onList)).toBe(true);
    });

    test("a refused review keeps Send review on the page with the focus on it", async () => {
      const { host, send } = await pressed(lang);
      await host.answer(false);
      expect(await settleMaybe(() => send.getAttribute("aria-busy") === null)).toBe(true);
      expect(screen.queryByRole("button", { name: w.send }) !== null).toBe(true);
      expect(await settleMaybe(() => document.activeElement === send)).toBe(true);
    });

    test("a focus the person moved elsewhere while it was sent stays there", async () => {
      const { host } = await pressed(lang);
      const refresh = screen.getByRole("button", { name: w.refresh });
      await act(async () => refresh.focus());
      await host.answer(true);
      expect(await settleMaybe(() => screen.queryByRole("button", { name: w.send }) === null)).toBe(
        true,
      );
      expect(document.activeElement === refresh).toBe(true);
    });
  });
}
