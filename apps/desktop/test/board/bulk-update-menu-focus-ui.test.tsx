import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { settleMaybe } from "../wait.ts";
import {
  act,
  bar,
  button,
  CARDS,
  card,
  cleanup,
  click,
  ctrl,
  fireEvent,
  ready,
  screen,
  setup,
} from "./bulk-ui-setup.tsx";

setDefaultTimeout(30_000);
afterEach(cleanup);

const branched = (id: string, position: number) =>
  card(id, "review", position, {
    branch: `fd/${id.toLowerCase()}`,
    worktreePath: `/w/${id}`,
    sessionStatus: "idle",
    sessionId: `s-${id}`,
  });
const UPDATABLE = [...CARDS, branched("F", 1), branched("G", 2), branched("H", 3)];

const WORDS = {
  en: {
    group: "Selection",
    more: "More actions for the selection",
    item: "Update 2 from the base",
    column: /^In review/,
    done: "Not updated",
  },
  "pt-BR": {
    group: "Seleção",
    more: "Mais ações da seleção",
    item: "Atualizar 2 com a base",
    column: /^Em revisão/,
    done: "Não atualizados",
  },
} as const;

const focusLabel = () => document.activeElement?.getAttribute("aria-label") ?? "";

// #5335 (child of #5153): on a narrow bar, Update from the base is under the "More actions" button. When a
// card stays selected after the run (refused), the bar stays; the focus should be on that button, not the board.
describe("board-bulk-ui: the focus after Update from the base run from the More menu (#5335)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = WORDS[language];
    test(`${language}: a refused card keeps the bar, and the focus is on the More actions button`, async () => {
      const { resize, restore } = setup({ language, cards: UPDATABLE, refuse: ["G"] });
      await ready();
      await resize(358);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: words.column }));
      });
      await ctrl("F", "G");
      const more = button(bar(words.group), words.more);
      more.focus();
      await act(async () => {
        fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
      });
      const item = screen.queryByRole("menuitem", { name: words.item });
      expect(item).not.toBeNull();
      await click(item as HTMLElement);
      await settleMaybe(
        () => (document.body.textContent ?? "").includes("G (") && focusLabel() === words.more,
      );
      expect([bar(words.group) !== null, focusLabel()]).toEqual([true, words.more]);
      restore();
    });
  }
});
