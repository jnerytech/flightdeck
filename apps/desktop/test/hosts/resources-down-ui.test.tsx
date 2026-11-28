import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");
const { panelOver, snapshot } = await import("./resources-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { down: "This host does not answer. Its resources show when it is back.", end: "End" },
  "pt-BR": {
    down: "Este host não responde. Os recursos aparecem quando ele voltar.",
    end: "Encerrar",
  },
} as const;

describe("a host that is not online never leaves the Resources panel blank or stale-actionable (#4585, #4587)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a host still connecting, with nothing read, says why there are no numbers`, async () => {
      const words = WORDS[lang];
      const { view, asked } = panelOver(lang, async () => snapshot, "online", 600_000);
      render(view("connecting"));
      expect(await settleMaybe(() => screen.queryByText(words.down) !== null)).toBe(true);
      expect(asked.length).toBe(0);
    });

    test(`${lang}: a first read that was refused gives way to the offline note when the host goes offline`, async () => {
      const words = WORDS[lang];
      const { view } = panelOver(
        lang,
        async () => {
          throw new RequestError("unavailable", "the host is busy");
        },
        "online",
        600_000,
      );
      const shown = render(view("online"));
      expect(await settleMaybe(() => screen.queryByRole("alert") !== null)).toBe(true);
      shown.rerender(view("offline"));
      expect(await settleMaybe(() => screen.queryByText(words.down) !== null)).toBe(true);
      expect(screen.queryByRole("alert") === null).toBe(true);
    });

    test(`${lang}: an open End confirmation closes when the host goes offline`, async () => {
      const words = WORDS[lang];
      const { view } = panelOver(lang, async () => snapshot, "online", 600_000);
      const shown = render(view("online"));
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: words.end }) !== null),
      ).toBe(true);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: words.end }));
      });
      expect(await settleMaybe(() => screen.queryByRole("alertdialog") !== null)).toBe(true);
      shown.rerender(view("offline"));
      expect(await settleMaybe(() => screen.queryByRole("alertdialog") === null)).toBe(true);
    });
  }
});
