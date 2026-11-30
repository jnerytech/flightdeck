import { afterEach, describe, expect, test } from "bun:test";
import type { Card } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { CardRuns } = await import("../../src/features/board/card-adjustment.tsx");

afterEach(cleanup);

const WORDS = {
  en: { heading: "Runs", none: "No runs yet." },
  "pt-BR": { heading: "Execuções", none: "Nenhuma execução ainda." },
} as const;

function runs(language: "en" | "pt-BR", list: Card["runs"]) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  render(
    <TContext.Provider value={store.i18n.t}>
      <CardRuns runs={list} formatDateTime={(iso) => iso} />
    </TContext.Provider>,
  );
  const words = WORDS[language];
  return {
    heading: screen.queryByRole("heading", { name: words.heading }) !== null,
    line: screen.queryByText(words.none) !== null,
    list: screen.queryByRole("list", { name: words.heading }) !== null,
  };
}

describe.each(["en", "pt-BR"] as const)(
  "card-runs-empty-ui: the card's runs say when there are none (#5382, %s)",
  (language) => {
    test("a card that never ran shows a line in words and no empty list", () => {
      expect(runs(language, [])).toEqual({ heading: true, line: true, list: false });
    });

    test("a card with a run shows the list and no line", () => {
      const run = { queuedAt: "2026-11-30T10:00:00Z" } as Card["runs"][number];
      expect(runs(language, [run])).toEqual({ heading: true, line: false, list: true });
    });
  },
);
