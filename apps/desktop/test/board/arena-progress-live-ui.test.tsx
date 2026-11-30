import { afterEach, describe, expect, test } from "bun:test";
import type { Arena, ArenaVariant } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { ArenaView } = await import("../../src/features/board/arena-view.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

type Lang = "en" | "pt-BR";
const SAID = {
  en: { one: "1 of 2 variants have finished", both: "2 of 2 variants have finished" },
  "pt-BR": { one: "1 de 2 variantes terminaram", both: "2 de 2 variantes terminaram" },
} as const;

const variant = (label: string, working: boolean): ArenaVariant => ({
  id: `v-${label}`,
  label,
  model: null,
  effort: null,
  persona: null,
  branch: `fd/x-${label}`,
  worktreePath: `/tmp/x-${label}`,
  queued: false,
  sessionStatus: working ? "running" : null,
  column: "review",
  startedAt: null,
  endedAt: null,
  durationMs: 1000,
  costUsd: null,
  files: [],
  checks: [],
  notice: null,
});
const arena = (a: boolean, b: boolean): Arena => ({
  cardId: "c1",
  variants: [variant("a", a), variant("b", b)],
});

const view = (lang: Lang, value: Arena) => (
  <TContext.Provider value={translator(lang)}>
    <ArenaView arena={value} loadDiff={async () => null} onChoose={() => {}} />
  </TContext.Provider>
);
/** What the page's status line says: text only, so a failed wait never prints the DOM. */
const said = () =>
  document.querySelector('[data-slot="arena-progress"]')?.textContent?.trim() ?? "no status line";

for (const lang of ["en", "pt-BR"] as const) {
  describe(`arena, the variants finish while the comparison is open, ${lang}`, () => {
    test("each variant that stops working is counted in a status line", async () => {
      const shown = render(view(lang, arena(true, true)));
      expect(said(), "nothing is said while the variants are still working").toBe("");
      shown.rerender(view(lang, arena(false, true)));
      expect(await settleMaybe(() => said() === SAID[lang].one, 500), `says: ${said()}`).toBe(true);
      shown.rerender(view(lang, arena(false, false)));
      expect(await settleMaybe(() => said() === SAID[lang].both, 500), `says: ${said()}`).toBe(
        true,
      );
    });

    test("a comparison that is already finished when it appears says nothing", () => {
      render(view(lang, arena(false, false)));
      expect(said()).toBe("");
    });
  });
}
