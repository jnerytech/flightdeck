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
    ? `${a.tagName}${a.getAttribute("aria-label") ? ` "${a.getAttribute("aria-label")}"` : ""}`
    : "none";
};

describe("a row's Archive leaves the keyboard focus on a live control (#5036)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: after Archive takes the row off the list the focus is not on the page body`, async () => {
      const w = WORDS[lang];
      const { store, view, stateWith } = hubOver(lang, {
        externals: {
          "h1/a1": external("a1", "/work/api"),
          "h1/a2": external("a2", "/work/api"),
        },
      });
      store.hostCommand = (async (
        _host: string,
        type: string,
        payload: { claudeSessionId: string },
      ) =>
        type === "session.meta.set"
          ? { claudeSessionId: payload.claudeSessionId, name: null, pinned: false, archived: true }
          : null) as never;
      const { rerender } = render(view(stateWith({})));
      await unfoldAll(act);
      expect(
        await settleMaybe(() => screen.queryAllByRole("button", { name: w.actions }).length === 2),
      ).toBe(true);
      const trigger = screen.queryAllByRole("button", { name: w.actions })[0] as HTMLElement;
      await act(async () => {
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
      });
      const item = screen.queryByRole("menuitem", { name: w.archive }) as HTMLElement;
      expect(item).not.toBeNull();
      await act(async () => {
        fireEvent.click(item);
      });
      await act(async () => {
        rerender(
          view(stateWith({ meta: { "h1/a1": { name: null, pinned: false, archived: true } } })),
        );
      });
      expect(
        await settleMaybe(() => screen.queryAllByRole("button", { name: w.actions }).length === 1),
      ).toBe(true);
      await settleMaybe(() => document.activeElement !== document.body, 1500);
      const a = document.activeElement;
      expect(
        a !== null && a !== document.body && a.isConnected,
        `the focus is on ${holder()}`,
      ).toBe(true);
    });
  }
});
