import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import { settle } from "../wait.ts";
import { CARDS, setup } from "./multi-setup.tsx";

setDefaultTimeout(30_000);
afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const LONG = `fd/feature-${"with-a-very-long-name-".repeat(4)}that-never-ends`;
const BREAKS = /\b(?:wrap-anywhere|break-all)\b/;
const meta = (id: string) =>
  document.querySelector(`[data-card='${id}'] [data-slot='card-meta']`) as HTMLElement | null;

describe.each(["en", "pt-BR"] as const)(
  "card-meta-wrap-ui: the line under a card's title with its branch can be read in full (#5283, %s)",
  (language) => {
    test("a long branch wraps instead of being cut by an ellipsis, and a card with none has no line", async () => {
      const [first, second] = CARDS;
      setup({
        language,
        cards: [
          { ...first, branch: LONG },
          { ...second, branch: null },
        ],
      });
      await settle(() => meta("A") !== null);
      const className = meta("A")?.className ?? "";
      expect({
        wraps: BREAKS.test(className),
        cut: /\btruncate\b/.test(className),
        text: meta("A")?.textContent === LONG,
        noLine: meta("B") === null,
      }).toEqual({ wraps: true, cut: false, text: true, noLine: true });
    });
  },
);
