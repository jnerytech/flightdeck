import { afterEach, describe, expect, test } from "bun:test";
import type { Card } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { CardDeps } = await import("../../src/features/board/card-deps.tsx");

afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const LONG =
  "feature-branch-with-a-very-long-name-that-has-no-spaces-at-all-and-keeps-going-on-and-on";

const base = {
  projectId: "p",
  column: "backlog",
  arenaOf: null,
  blocking: [],
  unblockWhen: "done",
  autoStart: null,
  unblockedAt: null,
  position: 1,
} as unknown as Card;
const blocker = { ...base, id: "a", title: LONG, blockedBy: [], waitingOn: [] } as Card;
const held = { ...base, id: "h", title: LONG, blockedBy: ["c1"], waitingOn: ["c1"] } as Card;
const main = { ...base, id: "c1", title: "Main", blockedBy: ["a"], waitingOn: ["a"] } as Card;

describe.each(["en", "pt-BR"] as const)(
  "card-deps-wrap-ui: a long blocker title breaks inside its row (#5109, %s)",
  (language) => {
    test("the title of a card this one holds up breaks too", () => {
      const holds = { ...main, blocking: ["h"] } as Card;
      render(
        <TContext.Provider value={translator(language)}>
          <CardDeps
            store={{ hostCommand: async () => ({}) } as never}
            hostId="h"
            card={holds}
            cards={[holds, held]}
            workflows={[]}
          />
        </TContext.Provider>,
      );
      const title = screen.queryByText(LONG);
      expect({
        shown: title !== null,
        breaks: /\b(?:wrap-anywhere|break-all)\b/.test(title?.getAttribute("class") ?? ""),
      }).toEqual({ shown: true, breaks: true });
    });

    test("the title can shrink and breaks anywhere", () => {
      render(
        <TContext.Provider value={translator(language)}>
          <CardDeps
            store={{ hostCommand: async () => ({}) } as never}
            hostId="h"
            card={main}
            cards={[main, blocker]}
            workflows={[]}
          />
        </TContext.Provider>,
      );
      const title = screen.queryByText(LONG);
      expect(title).not.toBeNull();
      const classes = title?.classList;
      expect({
        shrinks: classes?.contains("min-w-0"),
        breaks: classes?.contains("wrap-anywhere") || classes?.contains("break-all"),
      }).toEqual({ shrinks: true, breaks: true });
    });
  },
);
