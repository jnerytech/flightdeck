import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TracePanel } = await import("../../src/features/trace/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

// Issue #5060: Export trace had no busy state, so a second press sent a second export and opened a
// second save dialog while the first was still being answered.
const TRACE = {
  claudeSessionId: "c1",
  costUsd: null,
  durationMs: null,
  costliest: null,
  slowest: null,
  turns: [
    {
      id: "turn:1",
      kind: "turn",
      name: "turn",
      n: 1,
      label: "Fix the build",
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
    },
  ],
};

type Out = { filename: string; json: string; redacted: number } | null;

/** A host whose export answer waits until the test settles it, and that counts the asks and saves. */
function slowHost() {
  const state = { exports: 0, saves: 0, answer: (_out: Out) => {} };
  const store = {
    hostCommand: (_host: string, type: string) => {
      if (type === "trace.get") return Promise.resolve(TRACE);
      state.exports += 1;
      return new Promise<Out>((resolve) => {
        state.answer = resolve;
      });
    },
    system: {
      saveFile: async () => {
        state.saves += 1;
        return true;
      },
    },
  } as unknown as AppStore;
  return { store, state };
}

const NAMES = {
  en: { idle: "Export trace", busy: "Exporting…" },
  "pt-BR": { idle: "Exportar rastro", busy: "Exportando…" },
} as const;

const show = async (store: AppStore, language: "en" | "pt-BR") => {
  render(
    <TContext.Provider value={translator(language)}>
      <TracePanel store={store} hostId="h" claudeSessionId="c1" />
    </TContext.Provider>,
  );
  await uiIdle();
};

const click = async (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    if (button) fireEvent.click(button);
  });
};

describe("trace-export-busy: Export trace is busy until the host answers (#5060)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`a press makes the button busy and a second press sends nothing (${language})`, async () => {
      const { store, state } = slowHost();
      const names = NAMES[language];
      await show(store, language);
      await click(names.idle);
      await uiIdle();
      const busy = screen.queryByRole("button", { name: names.busy }) as HTMLButtonElement | null;
      expect(busy).not.toBeNull();
      expect(busy?.disabled).toBe(true);
      await act(async () => {
        if (busy) fireEvent.click(busy);
      });
      expect(state.exports).toBe(1);
      await act(async () => {
        state.answer({ filename: "trace-c1.json", json: "{}", redacted: 0 });
      });
      await uiIdle();
      expect(screen.queryByRole("button", { name: names.idle })).not.toBeNull();
      expect(state.saves).toBe(1);
    });
  }

  test("a refused export gives the button back", async () => {
    const { store, state } = slowHost();
    await show(store, "en");
    await click("Export trace");
    await uiIdle();
    expect(screen.queryByRole("button", { name: "Exporting…" })).not.toBeNull();
    await act(async () => {
      state.answer(null);
    });
    await uiIdle();
    expect(screen.queryByRole("button", { name: "Export trace" })).not.toBeNull();
    expect(state.saves).toBe(0);
  });
});
