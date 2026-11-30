import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { ReviewList } = await import("../../src/features/review/review-list.tsx");

afterEach(cleanup);

const LONG = `packages/${"very-long-directory-name/".repeat(6)}file.generated.ts`;

/** Issue #5087: a path longer than the row pushed the badge and the buttons out of a narrow window. */
describe("review-list: a long path breaks inside its box", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: the place of a comment wraps`, () => {
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 600_000,
      });
      store.i18n.start();
      render(
        <TContext.Provider value={store.i18n.t}>
          <ReviewList
            comments={
              [
                {
                  id: "c1",
                  path: LONG,
                  side: "new",
                  lineStart: 2,
                  lineEnd: 2,
                  quote: "total += price",
                  body: "Check this.",
                  state: "draft",
                  outdated: false,
                  author: "user",
                },
              ] as never
            }
            onUpdate={() => {}}
            onRemove={() => {}}
            onSend={() => {}}
          />
        </TContext.Provider>,
      );
      const place = screen.queryByText((text) => text.startsWith(`${LONG} ·`));
      expect(place).not.toBeNull();
      const wraps =
        place?.classList.contains("wrap-anywhere") || place?.classList.contains("break-all");
      expect(wraps).toBe(true);
    });
  }
});
