import { afterEach, describe, expect, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { translator } from "../../src/i18n/index.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { FirstRun } = await import("../../src/features/hosts/first-run.tsx");

afterEach(cleanup);

/**
 * Issue #5337: step 1 tells a person with no host to download the daemon from the Releases page, a
 * screen they cannot reach from inside the app yet. The step carries a button that opens it.
 */
for (const [lang, t] of [
  ["en", en],
  ["pt-BR", ptBR],
] as const) {
  describe(`first-run-releases (${lang})`, () => {
    test("step 1 has a button named for the Releases page that opens it once", () => {
      const opened: string[] = [];
      render(
        <TContext.Provider value={translator(lang)}>
          <FirstRun onCopy={() => undefined} onOpenReleases={() => opened.push("releases")} />
        </TContext.Provider>,
      );
      const button = screen.queryByRole("button", { name: t.welcome.openReleases });
      expect(button).not.toBeNull();
      fireEvent.click(button as HTMLElement);
      expect(opened).toEqual(["releases"]);
    });

    test("the button sits inside step 1", () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <FirstRun onCopy={() => undefined} onOpenReleases={() => undefined} />
        </TContext.Provider>,
      );
      const button = screen.queryByRole("button", { name: t.welcome.openReleases });
      const steps = [...document.querySelectorAll("ol > li")];
      expect(steps.map((li) => li.contains(button))).toEqual([true, false, false, false]);
    });
  });
}
