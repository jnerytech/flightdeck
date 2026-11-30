import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TracePanel } = await import("../../src/features/trace/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

const node = (over: Record<string, unknown>) => ({
  n: null,
  label: null,
  input: null,
  result: null,
  startMs: 0,
  durationMs: null,
  costUsd: null,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  error: false,
  children: [],
  ...over,
});

/** One turn with three tools under it: four replay steps. */
const TRACE = {
  claudeSessionId: "c1",
  costUsd: 0.1,
  durationMs: 5000,
  costliest: null,
  slowest: null,
  turns: [
    node({
      id: "turn:1",
      kind: "turn",
      name: "turn",
      n: 1,
      label: "Fix the build",
      children: ["a", "b", "c"].map((name) =>
        node({ id: `tool:${name}`, kind: "tool", name, input: `${name}.ts`, durationMs: 100 }),
      ),
    }),
  ],
};

const WORDS = {
  en: { replay: "Replay", previous: "Previous", next: "Next", speed: "Speed" },
  "pt-BR": { replay: "Replay", previous: "Anterior", next: "Próximo", speed: "Velocidade" },
} as const;

/** The replay of a four-step trace, open on step 1. */
async function replay(lang: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  store.hostCommand = (async () => TRACE) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <TracePanel store={store} hostId="h1" claudeSessionId="c1" />
    </TContext.Provider>,
  );
  const words = WORDS[lang];
  expect(
    await settleMaybe(() => screen.queryByRole("button", { name: words.replay }) !== null),
  ).toBe(true);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: words.replay })));
  const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
  /** Focuses the button first (a click does not move the focus), then presses it. */
  const press = (name: string) =>
    act(async () => {
      const target = button(name);
      target.focus();
      fireEvent.click(target);
    });
  /** What holds the focus, said for a failure message. */
  const holder = () =>
    `${document.activeElement?.tagName}${(document.activeElement as HTMLButtonElement | null)?.disabled ? " (disabled)" : ""}`;
  return { words, button, press, holder };
}

for (const lang of ["en", "pt-BR"] as const) {
  describe(`replay keeps the focus on a button that works, ${lang} (#5157)`, () => {
    test("Next on the last step hands the focus to Previous", async () => {
      const { words, button, press, holder } = await replay(lang);
      for (let i = 0; i < 3; i++) await press(words.next);
      expect(button(words.next).disabled).toBe(true);
      expect(document.activeElement === button(words.previous), `the focus is on ${holder()}`).toBe(
        true,
      );
    });

    test("Previous on the first step hands the focus to Next", async () => {
      const { words, button, press, holder } = await replay(lang);
      await press(words.next);
      await press(words.previous);
      expect(button(words.previous).disabled).toBe(true);
      expect(document.activeElement === button(words.next), `the focus is on ${holder()}`).toBe(
        true,
      );
    });

    test("a focus on another control does not move when a step button disables itself", async () => {
      const { words, button, press } = await replay(lang);
      await press(words.next);
      await press(words.next);
      const speed = screen.getByRole("combobox", { name: words.speed }) as HTMLElement;
      await act(async () => {
        speed.focus();
        fireEvent.click(button(words.next));
      });
      expect(button(words.next).disabled).toBe(true);
      expect(document.activeElement === speed).toBe(true);
    });
  });
}
