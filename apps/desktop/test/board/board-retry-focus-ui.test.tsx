import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { BoardView } = await import("../../src/features/board/board-view.tsx");
const { CardDetail } = await import("../../src/features/board/card-detail.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #4811: Try again removes the button that was pressed (the board shows its loading shape, the
// card page its "not found"), and the keyboard focus fell to the page body when the read ended. It goes
// to the first enabled button of the page, or to the new Try again when the read fails again.
type Lang = "en" | "pt-BR";
const WORDS = {
  en: { retry: "Try again", back: "Back to the board" },
  "pt-BR": { retry: "Tentar de novo", back: "Voltar ao board" },
} as const;

const project = { id: "p1", name: "api", path: "/p1", projectKey: "git:acme/api" };

/** What holds the focus: the button's name, or the element's tag when it is no button. */
const focused = () => {
  const el = document.activeElement;
  return el instanceof HTMLButtonElement ? (el.textContent ?? "") : (el?.tagName ?? "none");
};

async function pressRetry(name: string) {
  expect(await settleMaybe(() => screen.queryByRole("button", { name }) !== null, 3000)).toBe(true);
  const retry = screen.getByRole("button", { name });
  retry.focus();
  await act(async () => void fireEvent.click(retry));
}

describe("focus after Try again on the board page (#4811)", () => {
  /** The board whose `board.get` answers as `answers` says, in order. */
  async function openBoard(lang: Lang, answers: Array<"fail" | "ok">) {
    const queue = [...answers];
    const host = await fakeHostStore(
      {
        "board.get": () => {
          if (queue.shift() === "fail") throw new RequestError("internal", "board is down");
          return { project, cards: [] };
        },
      },
      { hostId: "h1", language: lang, fallback: {} },
    );
    host.store.i18n.start();
    render(
      <BoardView
        store={host.store}
        hostId="h1"
        projectId="p1"
        onOpenCard={() => {}}
        onOpenSettings={() => {}}
      />,
    );
  }

  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: the board arrives and the focus is on a button inside its body`, async () => {
      await openBoard(lang, ["fail", "ok"]);
      await pressRetry(w.retry);
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.retry }) === null),
      ).toBe(true);
      await settleMaybe(() => document.activeElement?.closest(".board-body") != null, 1000);
      expect({
        tag: document.activeElement?.tagName,
        inBody: document.activeElement?.closest(".board-body") != null,
      }).toEqual({ tag: "BUTTON", inBody: true });
    });

    test(`${lang}: the read fails again and the focus is on the new Try again`, async () => {
      await openBoard(lang, ["fail", "fail"]);
      await pressRetry(w.retry);
      expect(await settleMaybe(() => focused() === w.retry)).toBe(true);
    });
  }
});

describe("focus after Try again on the card page (#4811)", () => {
  /** The card page whose `card.get` refuses (busy), then answers as `then` says. */
  async function openCard(lang: Lang, then: "gone" | "busy") {
    let asks = 0;
    const host = await fakeHostStore(
      {
        "card.get": (payload: { cardId: string }) => {
          asks += 1;
          if (asks > 1 && then === "gone") {
            throw new RequestError("not_found", "no such card", "card_not_found", {
              id: payload.cardId,
            });
          }
          throw new RequestError("busy", "busy", "search_busy");
        },
      },
      { hostId: "h1", language: lang, fallback: {} },
    );
    host.store.i18n.start();
    render(
      <TContext.Provider value={host.store.i18n.t}>
        <CardDetail
          store={host.store}
          hostId="h1"
          cardId="missing"
          onOpenSettings={() => {}}
          onOpenWorkflows={() => {}}
          onBack={() => {}}
          onOpenCard={() => {}}
        />
      </TContext.Provider>,
    );
  }

  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: the card is gone and the focus is on Back to the board`, async () => {
      await openCard(lang, "gone");
      await pressRetry(w.retry);
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: w.retry }) === null),
      ).toBe(true);
      expect(await settleMaybe(() => focused() === w.back)).toBe(true);
    });

    test(`${lang}: the read is refused again and the focus stays on Try again`, async () => {
      await openCard(lang, "busy");
      await pressRetry(w.retry);
      await settleMaybe(() => false, 300);
      expect(focused()).toBe(w.retry);
    });
  }
});
