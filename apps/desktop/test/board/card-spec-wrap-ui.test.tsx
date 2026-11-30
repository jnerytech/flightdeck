import { afterEach, describe, expect, test } from "bun:test";
import type { Card } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { CardSpec } = await import("../../src/features/board/card-spec.tsx");

afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const PATH = `docs/specs/${"a-card-slug-that-is-very-long-".repeat(3)}and-never-ends.md`;
const BREAKS = /\b(?:wrap-anywhere|break-all|break-words)\b/;

describe.each(["en", "pt-BR"] as const)(
  "card-spec-wrap-ui: a long missing spec path breaks inside its status line (#5136, %s)",
  (language) => {
    test("the status line breaks a long word and may shrink beside Check", () => {
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 600_000,
      });
      store.i18n.start();
      // The host is not asked: the card carries the answer already.
      (store as unknown as { hostRequest: () => Promise<null> }).hostRequest = async () => null;
      const card = { id: "c1", specState: { found: false, path: PATH } } as unknown as Card;
      render(
        <TContext.Provider value={store.i18n.t}>
          <CardSpec store={store} hostId="h1" card={card} />
        </TContext.Provider>,
      );
      const line = screen.queryByText(new RegExp(PATH.replace(/[.]/g, "\\.")));
      expect(line).not.toBeNull();
      const className = line?.className ?? "";
      expect([BREAKS.test(className), /\bmin-w-0\b/.test(className)]).toEqual([true, true]);
    });
  },
);
