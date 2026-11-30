import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { PrWatchPanel } = await import("../../src/features/watch/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const TEXTS = {
  en: {
    read: "Could not read this card's watch.",
    change: "The host did not accept this change to the watch.",
    switch: "Watch and fix",
    extend: "Allow 2 more rounds",
    drop: "Drop the round",
  },
  "pt-BR": {
    read: "Não foi possível ler a vigília deste card.",
    change: "O host não aceitou essa mudança na vigília.",
    switch: "Vigiar e consertar",
    extend: "Permitir mais 2 rodadas",
    drop: "Descartar a rodada",
  },
} as const;

const HELD = {
  id: "r1",
  n: 1,
  status: "held",
  summary: "",
  drift: { outside: ["a.ts"], churn: 3, limit: 100 },
};

/** A panel whose host answers each call as the test says: false is a refusal, as the slice gives it. */
function open(lang: "en" | "pt-BR", watch: object, answers: Record<string, boolean>) {
  const asked: string[] = [];
  const answer = (name: string) => async () => {
    asked.push(name);
    return answers[name] ?? true;
  };
  const state = {
    watches: { "h/c": { cardId: "c", enabled: true, reason: "red", rounds: [], ...watch } },
    hosts: [{ id: "h", hostInfo: { features: ["watch.extend", "watch.resolveHeld"] } }],
  };
  const store = {
    getState: () => state,
    subscribe: () => () => {},
    prWatch: {
      load: answer("load"),
      set: answer("set"),
      extend: answer("extend"),
      resolveHeld: answer("resolveHeld"),
    },
  } as unknown as AppStore;
  render(
    <TContext.Provider value={translator(lang)}>
      <PrWatchPanel store={store} hostId="h" cardId="c" />
    </TContext.Provider>,
  );
  return { asked, answers };
}

/** Waits until the store was asked, then lets the panel take the answer: what is left to see is an assertion. */
const answered = async (asked: string[], name: string) => {
  await settle(() => asked.includes(name));
  await act(async () => {});
};

const press = async (name: string, last = false) => {
  const buttons = screen.queryAllByRole("button", { name });
  const button = last ? buttons.at(-1) : buttons[0];
  expect(button).not.toBeUndefined();
  await act(async () => {
    if (button) fireEvent.click(button);
  });
};

describe.each(["en", "pt-BR"] as const)(
  "a refusal of the watch is said in the panel (%s)",
  (lang) => {
    const text = TEXTS[lang];

    test("a refused read says so (#5327)", async () => {
      const { asked } = open(lang, { status: "watching" }, { load: false });
      await answered(asked, "load");
      expect(screen.queryByText(text.read)).not.toBeNull();
    });

    test("an accepted read says nothing (#5327)", async () => {
      const { asked } = open(lang, { status: "watching" }, {});
      await answered(asked, "load");
      expect(screen.queryByText(text.read)).toBeNull();
    });

    test("a refused switch says so, and an accepted press clears it (#5327)", async () => {
      const { answers, asked } = open(lang, { status: "watching" }, { set: false });
      const box = screen.queryByRole("checkbox", { name: text.switch });
      expect(box).not.toBeNull();
      await act(async () => {
        if (box) fireEvent.click(box);
      });
      await answered(asked, "set");
      expect(screen.queryByText(text.change)).not.toBeNull();
      asked.length = 0;
      answers.set = true;
      await act(async () => {
        if (box) fireEvent.click(box);
      });
      await answered(asked, "set");
      expect(screen.queryByText(text.change)).toBeNull();
    });

    test("a refused Allow more rounds says so (#5327)", async () => {
      const { asked } = open(
        lang,
        { status: "needs_you", roundsUsed: 3, maxRounds: 3 },
        { extend: false },
      );
      await press(text.extend);
      await answered(asked, "extend");
      expect(screen.queryByText(text.change)).not.toBeNull();
    });

    test("a refused drop of a held round says so (#5327)", async () => {
      const { asked } = open(lang, { status: "watching", rounds: [HELD] }, { resolveHeld: false });
      await press(text.drop);
      await press(text.drop, true);
      await answered(asked, "resolveHeld");
      expect(screen.queryByText(text.change)).not.toBeNull();
    });
  },
);
