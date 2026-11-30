import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { settleMaybe } from "../wait.ts";
import {
  act,
  bar,
  button,
  cleanup,
  click,
  ctrl,
  dialog,
  fireEvent,
  ready,
  screen,
  setup,
} from "./bulk-ui-setup.tsx";

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    group: "Selection",
    more: "More actions for the selection",
    item: "Discard…",
    cancel: "Cancel",
  },
  "pt-BR": {
    group: "Seleção",
    more: "Mais ações da seleção",
    item: "Descartar…",
    cancel: "Cancelar",
  },
} as const;

const focusLabel = () => document.activeElement?.getAttribute("aria-label") ?? "";

// #5324 (child of #5153): on a narrow bar, Discard… is under the "More actions" button. The confirm's
// Cancel put the focus on the board region, because the menu item that opened it was already gone.
describe("board-bulk-ui: Cancel on a Discard opened from the More menu (#5324)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = WORDS[language];
    test(`${language}: the focus is back on the More actions button`, async () => {
      const { resize, restore } = setup({ language });
      await ready();
      await resize(358);
      await ctrl("A", "B");
      const more = button(bar(words.group), words.more);
      more.focus();
      await act(async () => {
        fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
      });
      const item = screen.queryByRole("menuitem", { name: words.item });
      expect(item).not.toBeNull();
      await click(item as HTMLElement);
      await settleMaybe(() => dialog() !== null);
      await click(button(dialog(), words.cancel));
      await settleMaybe(() => dialog() === null && focusLabel() === words.more);
      expect([dialog() === null, focusLabel()]).toEqual([true, words.more]);
      restore();
    });
  }
});
