import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { panelOver, snapshot } = await import("./resources-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    loading: "Reading the host's resources…",
    offline: "This host does not answer. Its resources show when it is back.",
  },
  "pt-BR": {
    loading: "Lendo os recursos do host…",
    offline: "Este host não responde. Os recursos aparecem quando ele voltar.",
  },
} as const;

describe("the Resources panel says what it waits for (#4585)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: while the first read is out the panel says it is reading, then shows the numbers`, async () => {
      const words = WORDS[lang];
      let answer: (value: unknown) => void = () => {};
      const first = new Promise<unknown>((resolve) => {
        answer = resolve;
      });
      const { view } = panelOver(lang, () => first);
      render(view());
      expect(
        await settleMaybe(() => screen.queryByRole("status", { name: words.loading }) !== null),
      ).toBe(true);
      answer(snapshot);
      expect(
        await settleMaybe(() => document.querySelector("[data-slot='resources-memory']") !== null),
      ).toBe(true);
      expect(screen.queryByRole("status", { name: words.loading }) === null).toBe(true);
    });

    test(`${lang}: an offline host that was never read says why there are no numbers`, async () => {
      const words = WORDS[lang];
      const { view, asked } = panelOver(lang, async () => snapshot, "offline");
      render(view());
      expect(await settleMaybe(() => screen.queryByText(words.offline) !== null)).toBe(true);
      expect(screen.queryByRole("status", { name: words.loading }) === null).toBe(true);
      expect(asked.length).toBe(0);
    });
  }
});
