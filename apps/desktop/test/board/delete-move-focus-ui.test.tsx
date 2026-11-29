import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { settleMaybe, stays } from "../wait.ts";
import {
  act,
  CARDS,
  card,
  cleanup,
  dialog,
  fireEvent,
  focusAt,
  ready,
  screen,
  setup,
  titleOf,
} from "./bulk-ui-setup.tsx";
import { chooseFromCardMenu } from "./card-menu.ts";

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    actions: (title: string) => `Actions for ${title}`,
    remove: "Delete…",
    confirm: "Delete card",
    cancel: "Cancel",
    down: "Move down",
    done: "Done",
  },
  "pt-BR": {
    actions: (title: string) => `Ações de ${title}`,
    remove: "Excluir…",
    confirm: "Excluir card",
    cancel: "Cancelar",
    down: "Mover para baixo",
    done: "Concluído",
  },
} as const;

/** What the store keeps of the cards, as the host's events change it. */
const keep = (store: object, cards: object[]) =>
  (store as { update(patch: object): void }).update({
    cards: Object.fromEntries(cards.map((c) => [`h1/${(c as { id: string }).id}`, c])),
  });

/**
 * The host refuses the commands named, as `hostCommand` does after it raises the banner: it answers
 * null, once `answer` resolves (a real host answers well after the dialog has closed).
 */
function refuse(store: { hostCommand: unknown }, answer: Promise<void>, ...types: string[]) {
  const before = store.hostCommand as (host: string, type: string, payload: unknown) => unknown;
  store.hostCommand = ((host: string, type: string, payload: unknown) =>
    types.includes(type) ? answer.then(() => null) : before(host, type, payload)) as never;
}

/** The card's title sits in a column that shows: a hidden one takes no focus. */
const shown = (id: string) => titleOf(id)?.closest("[hidden]") === null;

const onCard = (id: string) => {
  const at = focusAt();
  return at.card === id && at.open;
};

/**
 * The dialog's close has given the focus to the board. The dialog leaves the page a moment before its close
 * runs, so "the dialog is gone" does not say it: a focus the person moves in that gap is taken back.
 */
const onBoard = () => focusAt().card === null && document.activeElement !== document.body;

describe("board-delete-move-focus-ui: the focus after a delete or a move the host refuses, or whose card is out of sight (#4962, #4963, #4964)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = WORDS[language];

    test(`a refused delete leaves the focus on the card, not on the board (${language})`, async () => {
      const { store } = setup({ language });
      await ready();
      let answer = () => {};
      refuse(store, new Promise<void>((resolve) => (answer = resolve)), "card.delete");
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions("A"), words.remove);
      const confirm = screen.queryByRole("button", { name: words.confirm });
      expect(confirm).not.toBeNull();
      await act(async () => {
        if (confirm) fireEvent.click(confirm);
      });
      await settleMaybe(() => dialog() === null);
      // The dialog is gone and the focus is on the board; the host's refusal comes after.
      expect(await settleMaybe(onBoard)).toBe(true);
      await act(async () => answer());
      await settleMaybe(() => onCard("A"));
      expect(onCard("A")).toBe(true);
    });

    test(`a refused delete does not take the focus from where the person went (${language})`, async () => {
      const { store } = setup({ language });
      await ready();
      let answer = () => {};
      refuse(store, new Promise<void>((resolve) => (answer = resolve)), "card.delete");
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions("A"), words.remove);
      const confirm = screen.queryByRole("button", { name: words.confirm });
      expect(confirm).not.toBeNull();
      await act(async () => {
        if (confirm) fireEvent.click(confirm);
      });
      expect(await settleMaybe(() => dialog() === null)).toBe(true);
      // The person goes to B once the dialog's close is over: before it, the close would take the focus back.
      expect(await settleMaybe(onBoard)).toBe(true);
      await act(async () => {
        titleOf("B")?.focus();
      });
      await act(async () => answer());
      await stays(() => onCard("B"));
      expect(onCard("B")).toBe(true);
    });

    test(`a card whose column is out of sight on a narrow board: Cancel shows the column and focuses the card (${language})`, async () => {
      const { store, resize } = setup({ language });
      await ready();
      await resize(358);
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions("A"), words.remove);
      await settleMaybe(() => dialog() !== null);
      // Another session moves the card while the dialog is open: its column is no longer the one showing.
      await act(async () => {
        keep(
          store,
          CARDS.map((c) => ((c as { id: string }).id === "A" ? card("A", "done", 2) : c)),
        );
      });
      // The premise: the card's column is a hidden one, whose title no browser focuses.
      expect(shown("A")).toBe(false);
      const cancel = screen.queryByRole("button", { name: words.cancel });
      expect(cancel).not.toBeNull();
      await act(async () => {
        if (cancel) fireEvent.click(cancel);
      });
      await settleMaybe(() => dialog() === null);
      await settleMaybe(() => shown("A") && onCard("A"));
      expect(shown("A") && onCard("A")).toBe(true);
    });

    test(`a refused move leaves no refocus waiting: the card's next move takes no focus (${language})`, async () => {
      const { store } = setup({ language });
      await ready();
      refuse(store, Promise.resolve(), "card.move");
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions("A"), words.down);
      await settleMaybe(() => onCard("A"));
      // The person goes to another card; then the card moves for another reason (a host event).
      await act(async () => {
        titleOf("B")?.focus();
      });
      await act(async () => {
        keep(
          store,
          CARDS.map((c) => ((c as { id: string }).id === "A" ? card("A", "backlog", 4) : c)),
        );
      });
      await stays(() => onCard("B"));
      expect(onCard("B")).toBe(true);
    });
  }
});
