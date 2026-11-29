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

// Issue #4806: Remove, Dismiss and Save on a draft comment are plain buttons. A double click sent the
// request twice: the host took the first and refused the second ("no such comment"), so the person
// saw an error for a comment that was gone. #4770 already guards Add, Send review and Undo.

type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    remove: /^Remove the comment on src\/a\.ts/,
    dismiss: /^Dismiss the finding at src\/a\.ts/,
    edit: /^Edit the comment on src\/a\.ts/,
    box: "Comment text",
    save: "Save comment",
  },
  "pt-BR": {
    remove: /^Remover o comentário em src\/a\.ts/,
    dismiss: /^Dispensar o achado em src\/a\.ts/,
    edit: /^Editar o comentário em src\/a\.ts/,
    box: "Texto do comentário",
    save: "Salvar comentário",
  },
} as const;

const CHANGES = {
  target: "session:c1",
  root: "/work/api",
  base: null,
  position: null,
  files: [],
} as unknown as ChangesResult;

const draft = (author: "person" | "reviewer") => ({
  id: "r1",
  target: "session:c1",
  path: "src/a.ts",
  side: "new",
  lineStart: 1,
  lineEnd: 1,
  quote: "new",
  body: "rename this",
  author,
  state: "draft",
  createdAt: "2026-11-29T10:00:00Z",
  sentAt: null,
  outdated: false,
});

/** The panel over a host that lists one draft and holds `review.remove` and `review.update` until the test answers. */
function opened(lang: Lang, author: "person" | "reviewer") {
  const asked: string[] = [];
  const waiting: Array<{ resolve: (value: unknown) => void }> = [];
  const store = {
    hostRequest: async () => ({ ok: true, data: CHANGES }),
    hostCommand: (_host: string, type: string) => {
      asked.push(type);
      if (type === "review.list") return Promise.resolve({ comments: [draft(author)] });
      return new Promise((resolve) => waiting.push({ resolve }));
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
    answer: async () => {
      await act(async () => {
        for (const w of waiting.splice(0)) w.resolve({});
      });
    },
  };
}

describe("a second press on a draft comment's button before the host answers sends nothing (#4806)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: Remove pressed twice removes the comment once, and the button is busy`, async () => {
      const host = opened(lang, "person");
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.remove }) !== null),
      ).toBe(true);
      const remove = screen.getByRole("button", { name: w.remove });
      await act(async () => {
        fireEvent.click(remove);
        fireEvent.click(remove);
      });
      expect({
        sent: host.count("review.remove"),
        busy: remove.getAttribute("aria-busy"),
      }).toEqual({ sent: 1, busy: "true" });
      await host.answer();
    });

    test(`${lang}: Dismiss pressed twice dismisses the finding once, and the button is busy`, async () => {
      const host = opened(lang, "reviewer");
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.dismiss }) !== null),
      ).toBe(true);
      const dismiss = screen.getByRole("button", { name: w.dismiss });
      await act(async () => {
        fireEvent.click(dismiss);
        fireEvent.click(dismiss);
      });
      expect({
        sent: host.count("review.remove"),
        busy: dismiss.getAttribute("aria-busy"),
      }).toEqual({ sent: 1, busy: "true" });
      await host.answer();
    });

    test(`${lang}: Save pressed twice saves the edit once, and the button is busy`, async () => {
      const host = opened(lang, "person");
      expect(await settleMaybe(() => screen.queryByRole("button", { name: w.edit }) !== null)).toBe(
        true,
      );
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.edit })));
      await act(
        async () =>
          void fireEvent.change(screen.getByRole("textbox", { name: w.box }), {
            target: { value: "rename that" },
          }),
      );
      const save = screen.getByRole("button", { name: w.save });
      await act(async () => {
        fireEvent.click(save);
        fireEvent.click(save);
      });
      expect({
        sent: host.count("review.update"),
        busy: save.getAttribute("aria-busy"),
      }).toEqual({ sent: 1, busy: "true" });
      await host.answer();
    });
  }
});
