import { afterEach, describe, expect, test } from "bun:test";
import type { Card } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { CardConflicts } = await import("../../src/features/board/card-conflicts.tsx");

afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const LONG = `feature-branch-${"with-a-very-long-name-".repeat(4)}that-never-ends`;
const BREAKS = /\b(?:wrap-anywhere|break-all|break-words)\b/;

describe.each(["en", "pt-BR"] as const)(
  "card-conflicts-wrap-ui: a long conflicting card title breaks inside the details (#5135, %s)",
  (language) => {
    test("the title button breaks a long word and may shrink in its row", () => {
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 600_000,
      });
      store.i18n.start();
      const card = {
        id: "c1",
        mayConflict: [{ cardId: "c2", title: LONG, files: ["src/login.ts"] }],
      } as unknown as Card;
      render(
        <TContext.Provider value={store.i18n.t}>
          <CardConflicts card={card} onOpenCard={() => {}} />
        </TContext.Provider>,
      );
      const title = screen.queryByRole("button", { name: LONG });
      expect(title).not.toBeNull();
      const className = title?.className ?? "";
      expect([BREAKS.test(className), /\bmin-w-0\b/.test(className)]).toEqual([true, true]);
    });
  },
);
