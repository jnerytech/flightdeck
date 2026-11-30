import { afterEach, describe, expect, test } from "bun:test";
import type { Arena, ArenaVariant } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { CardArena } = await import("../../src/features/board/card-arena.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    open: "Start in arena",
    begin: "Start",
    comparison: "Arena comparison",
    choose: "Choose variant a",
    confirm: "Choose variant",
    chosen: "Variant a chosen",
  },
  "pt-BR": {
    open: "Iniciar em arena",
    begin: "Iniciar",
    comparison: "Comparação da arena",
    choose: "Escolher a variante a",
    confirm: "Escolher variante",
    chosen: "Variante a escolhida",
  },
} as const;

const finished = (label: string): ArenaVariant => ({
  id: `v-${label}`,
  label,
  model: null,
  effort: null,
  persona: null,
  branch: `fd/x-${label}`,
  worktreePath: `/tmp/x-${label}`,
  queued: false,
  sessionStatus: null,
  column: "review",
  startedAt: null,
  endedAt: null,
  durationMs: 1000,
  costUsd: null,
  files: [],
  checks: [],
  notice: null,
});
const ARENA: Arena = { cardId: "c1", variants: [finished("a"), finished("b")] };

/** A card with no arena yet; the host answers a start with a finished comparison and a choice with the card. */
function mount(lang: Lang) {
  const store = {
    hostCommand: async (_host: string, type: string) =>
      type === "card.startArena" ? ARENA : type === "card.chooseVariant" ? { id: "c1" } : ARENA,
    personas: { ref: () => null },
  };
  render(
    <TContext.Provider value={translator(lang)}>
      <button type="button">before</button>
      <CardArena
        store={store as never}
        hostId="h1"
        card={
          { id: "c1", arenaVariants: 0, arenaOf: null, worktreePath: null, queued: false } as never
        }
        enabled
        personas={false}
        moment="m1"
        personaName={(id) => id}
      >
        {({ start, view }) => (
          <>
            {start}
            {view}
          </>
        )}
      </CardArena>
    </TContext.Provider>,
  );
  const words = WORDS[lang];
  const press = async (button: HTMLElement | null) => {
    expect(button !== null, "the button to press is on the page").toBe(true);
    await act(async () => {
      button?.focus();
      if (button) fireEvent.click(button);
    });
  };
  const comparison = () => screen.queryByRole("region", { name: words.comparison });
  return { words, press, comparison };
}

for (const lang of ["en", "pt-BR"] as const) {
  describe(`arena, the keyboard focus after a press that removes the pressed button, ${lang} (#5168)`, () => {
    test("Start in arena leaves the focus in the comparison it brings", async () => {
      const { words, press, comparison } = mount(lang);
      await press(screen.queryByRole("button", { name: words.open }));
      await press(
        within(screen.queryByRole("dialog") as HTMLElement).queryByRole("button", {
          name: words.begin,
        }),
      );
      expect(await settleMaybe(() => comparison() !== null)).toBe(true);
      expect(
        await settleMaybe(() => comparison()?.contains(document.activeElement) === true, 1000),
        "the focus is inside the comparison",
      ).toBe(true);
    });

    test("choosing a variant puts the focus on a status line that names it", async () => {
      const { words, press, comparison } = mount(lang);
      await press(screen.queryByRole("button", { name: words.open }));
      await press(
        within(screen.queryByRole("dialog") as HTMLElement).queryByRole("button", {
          name: words.begin,
        }),
      );
      expect(await settleMaybe(() => comparison() !== null)).toBe(true);
      await press(screen.queryByRole("button", { name: words.choose }));
      await press(screen.queryByRole("button", { name: words.confirm }));
      expect(await settleMaybe(() => comparison() === null)).toBe(true);
      expect(
        await settleMaybe(
          () => document.activeElement?.textContent?.includes(words.chosen) === true,
          1000,
        ),
        "the focus is on the status line that names the chosen variant",
      ).toBe(true);
    });
  });
}
