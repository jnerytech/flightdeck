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
    model: "Model of variant 1",
    comparison: "Arena comparison",
  },
  "pt-BR": {
    open: "Iniciar em arena",
    begin: "Iniciar",
    model: "Modelo da variante 1",
    comparison: "Comparação da arena",
  },
} as const;

const variant = (label: string): ArenaVariant => ({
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
const ARENA: Arena = { cardId: "c1", variants: [variant("a"), variant("b")] };

/** A card that can start an arena; the host holds the answer of a start until the test lets it go. */
function mount(lang: Lang, answer: "arena" | "refuse") {
  const started: number[] = [];
  const waiting: Array<() => void> = [];
  const store = {
    hostCommand: async (_host: string, type: string) => {
      if (type !== "card.startArena") return null;
      started.push(started.length + 1);
      await new Promise<void>((resolve) => waiting.push(resolve));
      return answer === "arena" ? ARENA : null;
    },
    personas: { ref: () => null },
  };
  render(
    <TContext.Provider value={translator(lang)}>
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
      if (button) fireEvent.click(button);
    });
  };
  // A press the page may refuse: a button that is off or gone sends nothing.
  const tryPress = async (button: HTMLElement | null) => {
    if (button) await press(button);
  };
  const answerNow = async () => {
    await act(async () => {
      for (const release of waiting.splice(0)) release();
    });
  };
  const begin = () => screen.queryByRole("button", { name: words.begin });
  return { words, press, tryPress, started, answerNow, begin };
}

for (const lang of ["en", "pt-BR"] as const) {
  describe(`arena, a start that is on its way, ${lang}`, () => {
    test("the form stays open, and a second press of Start sends no second request", async () => {
      const { words, press, tryPress, started, begin } = mount(lang, "arena");
      await press(screen.queryByRole("button", { name: words.open }));
      await press(begin());
      expect(begin() !== null, "the form is still open while the host answers").toBe(true);
      await tryPress(begin());
      expect(started.length, "requests to start an arena sent to the host").toBe(1);
    });

    test("a refused start keeps the form with the model that was typed", async () => {
      const { words, press, answerNow, begin } = mount(lang, "refuse");
      await press(screen.queryByRole("button", { name: words.open }));
      const field = screen.queryByLabelText(words.model) as HTMLInputElement | null;
      expect(field !== null, "the model field is on the form").toBe(true);
      await act(async () => {
        if (field) fireEvent.change(field, { target: { value: "opus-x" } });
      });
      await press(begin());
      await answerNow();
      const kept = await settleMaybe(
        () => (screen.queryByLabelText(words.model) as HTMLInputElement | null)?.value === "opus-x",
        1000,
      );
      expect(kept, "the form is open and still holds the typed model").toBe(true);
    });

    test("an answered start closes the form and shows the comparison", async () => {
      const { words, press, answerNow, begin } = mount(lang, "arena");
      await press(screen.queryByRole("button", { name: words.open }));
      await press(begin());
      await answerNow();
      const shown = await settleMaybe(
        () => screen.queryByLabelText(words.comparison) !== null && begin() === null,
        1000,
      );
      expect(shown, "the comparison is shown and the form is closed").toBe(true);
    });
  });
}
