import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { DEFAULT_HUB_FILTER } = await import("../../src/features/sessions/domain/hub.ts");
const { external, hubOver } = await import("./hub-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { noMatch: "No session matches the filters", filters: "Filters" },
  "pt-BR": { noMatch: "Nenhuma sessão corresponde aos filtros", filters: "Filtros" },
} as const;

describe("a stored persona that no session lists is not applied (#4574)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the sessions are listed, nothing says no match, and the filter button counts no filter`, async () => {
      const words = WORDS[lang];
      const { store, view, stateWith } = hubOver(lang, {
        externals: { "h1/a1": external("a1", "/work/api") },
      });
      // A persona the person picked when a session ran in it; none runs in it now.
      store.viewPrefs.saveHubFilter({ ...DEFAULT_HUB_FILTER, persona: "ghost" });
      render(view(stateWith({})));
      // The project's header is the list: it is drawn when the persona is not applied.
      expect(
        await settleMaybe(
          () =>
            screen.queryByRole("button", { name: /^(Show or hide|Mostrar ou esconder) / }) !== null,
        ),
      ).toBe(true);
      expect(screen.queryByText(words.noMatch) === null).toBe(true);
      // A name with a count in it would not match: nothing narrows the list.
      expect(screen.queryByRole("button", { name: words.filters }) !== null).toBe(true);
    });
  }
});
