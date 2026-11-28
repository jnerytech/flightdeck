import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { hubOver } = await import("./hub-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { loading: "Reading the sessions…", none: "No session yet", expand: "Expand all" },
  "pt-BR": { loading: "Lendo as sessões…", none: "Nenhuma sessão ainda", expand: "Expandir tudo" },
} as const;

describe("a host whose lists have not arrived is waited for, not shown as empty (#4572)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the page says it is reading, offers no fold buttons, and gives way to the empty state`, async () => {
      const words = WORDS[lang];
      const { view, stateWith } = hubOver(lang);
      const shown = render(view(stateWith({ hub: {} })));
      expect(
        await settleMaybe(() => screen.queryByRole("status", { name: words.loading }) !== null),
      ).toBe(true);
      expect(screen.queryByRole("button", { name: words.expand }) === null).toBe(true);
      expect(screen.queryByText(words.none) === null).toBe(true);

      shown.rerender(view(stateWith({})));
      expect(await settleMaybe(() => screen.queryByText(words.none) !== null)).toBe(true);
      expect(screen.queryByRole("status", { name: words.loading }) === null).toBe(true);
    });
  }
});
