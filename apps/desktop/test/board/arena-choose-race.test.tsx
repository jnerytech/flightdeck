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
  en: { choose: "Choose variant a", confirm: "Choose variant", chooseB: "Choose variant b" },
  "pt-BR": {
    choose: "Escolher a variante a",
    confirm: "Escolher variante",
    chooseB: "Escolher a variante b",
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

/** A card that has its arena; the host holds the answer of a choice until the test lets it go. */
function mount(lang: Lang, answer: "card" | "refuse") {
  const chosen: string[] = [];
  const waiting: Array<() => void> = [];
  const store = {
    hostCommand: async (_host: string, type: string, args: { variantId?: string }) => {
      if (type !== "card.chooseVariant") return ARENA;
      chosen.push(args.variantId ?? "");
      await new Promise<void>((resolve) => waiting.push(resolve));
      return answer === "card" ? { id: "c1" } : null;
    },
    personas: { ref: () => null },
  };
  render(
    <TContext.Provider value={translator(lang)}>
      <CardArena
        store={store as never}
        hostId="h1"
        card={
          { id: "c1", arenaVariants: 2, arenaOf: null, worktreePath: null, queued: false } as never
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
  // A press the page may refuse: a button that is off sends no click, and a dialog that never opened has nothing to confirm.
  const tryPress = async (button: HTMLElement | null) => {
    if (button) await press(button);
  };
  const answerNow = async () => {
    await act(async () => {
      for (const release of waiting.splice(0)) release();
    });
  };
  const ready = () =>
    settleMaybe(() => screen.queryByRole("button", { name: words.choose }) !== null);
  return { words, press, tryPress, chosen, answerNow, ready };
}

for (const lang of ["en", "pt-BR"] as const) {
  describe(`arena, a choice that is on its way, ${lang}`, () => {
    test("a second choice of the same variant before the host answers sends no second request", async () => {
      const { words, press, tryPress, chosen, ready } = mount(lang, "card");
      expect(await ready()).toBe(true);
      await press(screen.queryByRole("button", { name: words.choose }));
      await press(screen.queryByRole("button", { name: words.confirm }));
      await tryPress(screen.queryByRole("button", { name: words.choose }));
      await tryPress(screen.queryByRole("button", { name: words.confirm }));
      expect(chosen.length, "requests for a choice sent to the host").toBe(1);
    });

    test("another variant cannot be chosen while a choice is on its way", async () => {
      const { words, press, tryPress, chosen, ready } = mount(lang, "card");
      expect(await ready()).toBe(true);
      await press(screen.queryByRole("button", { name: words.choose }));
      await press(screen.queryByRole("button", { name: words.confirm }));
      await tryPress(screen.queryByRole("button", { name: words.chooseB }));
      await tryPress(screen.queryByRole("button", { name: words.confirm }));
      expect(chosen, "variants asked for, in order").toEqual(["v-a"]);
    });

    test("a refused choice gives the focus back to that variant's Choose button", async () => {
      const { words, press, answerNow, ready } = mount(lang, "refuse");
      expect(await ready()).toBe(true);
      await press(screen.queryByRole("button", { name: words.choose }));
      await press(screen.queryByRole("button", { name: words.confirm }));
      await answerNow();
      expect(
        await settleMaybe(
          () => document.activeElement === screen.queryByRole("button", { name: words.choose }),
          1000,
        ),
        "the focus is on the Choose button of the variant",
      ).toBe(true);
    });
  });
}
