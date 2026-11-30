import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { settleMaybe, stays } from "../wait.ts";
import { act, cleanup, fireEvent, ready, screen, setup } from "./bulk-ui-setup.tsx";
import { chooseFromCardMenu } from "./card-menu.ts";

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    actions: "Actions for A",
    move: "Move to In progress",
    said: "Moved to In progress: A",
    down: "Move down",
    reordered: "Reordered in Backlog: A",
  },
  "pt-BR": {
    actions: "Ações de A",
    move: "Mover para Em andamento",
    said: "Movido para Em andamento: A",
    down: "Mover para baixo",
    reordered: "Reordenado em Backlog: A",
  },
} as const;

/** What the store was told to show as a success, from now on. */
function successes(store: { success(text: string): void }) {
  const shown: string[] = [];
  store.success = (text: string) => {
    shown.push(text);
  };
  return shown;
}

describe("board-move-announce-ui: a card move the host accepted says what it did (#5440)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = WORDS[language];

    test(`an accepted move names the card and the column it went to (${language})`, async () => {
      const { store } = setup({ language });
      await ready();
      const shown = successes(store);
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions, words.move);
      expect(await settleMaybe(() => shown.length > 0)).toBe(true);
      expect(shown).toEqual([words.said]);
    });

    test(`a move within the column says it reordered the card, not that it changed column (${language})`, async () => {
      const { store } = setup({ language });
      await ready();
      const shown = successes(store);
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions, words.down);
      expect(await settleMaybe(() => shown.length > 0)).toBe(true);
      expect(shown).toEqual([words.reordered]);
    });

    test(`a refused move shows no success (${language})`, async () => {
      const { store } = setup({ language });
      await ready();
      const shown = successes(store);
      const before = store.hostCommand as (host: string, type: string, payload: unknown) => unknown;
      let refused = false;
      store.hostCommand = ((host: string, type: string, payload: unknown) => {
        if (type !== "card.move") return before(host, type, payload);
        refused = true;
        return Promise.resolve(null);
      }) as never;
      await chooseFromCardMenu({ act, fireEvent, screen }, words.actions, words.move);
      expect(await settleMaybe(() => refused)).toBe(true);
      await stays(() => shown.length === 0);
      expect(shown).toEqual([]);
    });
  }
});
