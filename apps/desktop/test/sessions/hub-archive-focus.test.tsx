import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { unfoldAll } from "../unfold.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { external, hubOver } = await import("./hub-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { actions: /^Actions of /, archive: "Archive" },
  "pt-BR": { actions: /^Ações de /, archive: "Arquivar" },
} as const;

/** What holds the focus, as text: a failed check never prints a DOM node. */
const holder = () => {
  const a = document.activeElement;
  return a
    ? `${a.tagName}${a.getAttribute("aria-label") ? ` "${a.getAttribute("aria-label")}"` : ""}${a.hasAttribute("data-slot") ? ` [${a.getAttribute("data-slot")}]` : ""}`
    : "none";
};

const ROWS = {
  a1: { name: null, pinned: false, archived: true },
  a2: { name: null, pinned: false, archived: true },
};

/** A hub over `ids` sessions whose host archives what it is asked to; `archive` presses Archive on the first row. */
async function hub(lang: "en" | "pt-BR", ids: Array<"a1" | "a2">) {
  const w = WORDS[lang];
  const { store, view, stateWith } = hubOver(lang, {
    externals: Object.fromEntries(ids.map((id) => [`h1/${id}`, external(id, "/work/api")])),
  });
  store.hostCommand = (async (_host: string, type: string, payload: { claudeSessionId: string }) =>
    type === "session.meta.set"
      ? { claudeSessionId: payload.claudeSessionId, name: null, pinned: false, archived: true }
      : null) as never;
  const { rerender } = render(view(stateWith({})));
  await unfoldAll(act);
  const buttons = () => screen.queryAllByRole("button", { name: w.actions });
  expect(await settleMaybe(() => buttons().length === ids.length)).toBe(true);
  const labels = buttons().map((b) => b.getAttribute("aria-label"));
  const archive = async () => {
    await act(async () => {
      fireEvent.pointerDown(buttons()[0] as HTMLElement, {
        button: 0,
        ctrlKey: false,
        pointerType: "mouse",
      });
    });
    const item = screen.queryByRole("menuitem", { name: w.archive });
    expect(item).not.toBeNull();
    await act(async () => {
      fireEvent.click(item as HTMLElement);
    });
  };
  /** The host's list now holds the first row as archived: the row leaves the page. */
  const gone = async () => {
    await act(async () => {
      rerender(view(stateWith({ meta: { [`h1/${ids[0]}`]: ROWS[ids[0] as "a1"] } })));
    });
    expect(await settleMaybe(() => buttons().length === ids.length - 1)).toBe(true);
  };
  return { labels, archive, gone };
}

const focusOn = (label: string | null | undefined) =>
  settleMaybe(() => document.activeElement?.getAttribute("aria-label") === label, 1500);

describe("a row's Archive leaves the keyboard focus on a live control (#5036)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the focus goes to the next row's actions button`, async () => {
      const h = await hub(lang, ["a1", "a2"]);
      await h.archive();
      await h.gone();
      await focusOn(h.labels[1]);
      expect(document.activeElement?.getAttribute("aria-label") === h.labels[1], holder()).toBe(
        true,
      );
    });

    test(`${lang}: archiving the last row on the page puts the focus on the page title`, async () => {
      const h = await hub(lang, ["a1"]);
      await h.archive();
      await h.gone();
      await settleMaybe(
        () => document.activeElement?.getAttribute("data-slot") === "page-title",
        1500,
      );
      expect(document.activeElement?.getAttribute("data-slot") === "page-title", holder()).toBe(
        true,
      );
    });

    test(`${lang}: a menu still closing when the row leaves does not keep the focus`, async () => {
      const h = await hub(lang, ["a1", "a2"]);
      await h.archive();
      // Radix keeps the closing menu (and the focus in it) until its exit animation ends.
      const closing = document.body.appendChild(document.createElement("div"));
      closing.setAttribute("data-state", "closed");
      const entry = closing.appendChild(document.createElement("button"));
      entry.focus();
      await h.gone();
      await focusOn(h.labels[1]);
      expect(document.activeElement?.getAttribute("aria-label") === h.labels[1], holder()).toBe(
        true,
      );
    });
  }
});
