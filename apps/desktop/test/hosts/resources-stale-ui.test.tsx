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
    end: "End",
    stale: "These are the last numbers the host sent. It does not answer now.",
    reason: "pc is offline: reconnect it to change this.",
  },
  "pt-BR": {
    end: "Encerrar",
    stale: "Estes são os últimos números que o host enviou. Ele não responde agora.",
    reason: "pc está desconectado: reconecte-o para mudar isto.",
  },
} as const;

describe("the numbers of a host that went offline are said to be old, and End waits for it (#4587)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: after the host goes offline the panel keeps the numbers, says they are the last read and disables End with its reason`, async () => {
      const words = WORDS[lang];
      const { view } = panelOver(lang, async () => snapshot, "online", 600_000);
      const shown = render(view("online"));
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: words.end }) !== null),
      ).toBe(true);
      expect(screen.queryByText(words.stale) === null).toBe(true);
      expect(screen.queryByRole("button", { name: words.end })?.hasAttribute("disabled")).toBe(
        false,
      );

      shown.rerender(view("offline"));
      expect(await settleMaybe(() => screen.queryByText(words.stale) !== null)).toBe(true);
      expect(document.querySelector("[data-slot='resources-memory']") !== null).toBe(true);
      expect(screen.queryByRole("button", { name: words.end })?.hasAttribute("disabled")).toBe(
        true,
      );
      expect(screen.queryByText(words.reason) !== null).toBe(true);
    });
  }
});
