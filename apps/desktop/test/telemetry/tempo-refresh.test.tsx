import { afterEach, describe, expect, test } from "bun:test";
import type { TelemetryItem, TelemetryPrompt } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { TempoPanel } = await import("../../src/features/telemetry/tempo-panel.tsx");

afterEach(cleanup);

/** Issue #5028: a live session can be read again from the Tempo tab, and a refusal keeps the last reading. */
const tool = (at: number, toolName: string): TelemetryItem => ({
  kind: "tool",
  at,
  toolName,
  durationMs: 40,
  costUsd: null,
  success: true,
  error: null,
  decision: null,
  source: null,
  waitMs: null,
});
const reading = (...names: string[]): { prompts: TelemetryPrompt[] } => ({
  prompts: [
    {
      promptId: "p1",
      startedAt: 1000,
      endedAt: 2000,
      costUsd: 0,
      waitMs: 0,
      items: names.map((name, i) => tool(1000 + i, name)),
    },
  ],
});
const REFUSED = { ok: false, code: "not_found", message: "no such session" } as const;

const LANGS = [
  {
    lang: "en",
    refresh: "Refresh",
    failed: "Could not refresh the timing of this session:",
    last: "The prompts below are the last reading.",
  },
  {
    lang: "pt-BR",
    refresh: "Atualizar",
    failed: "Não foi possível atualizar o tempo desta sessão:",
    last: "Os prompts abaixo são a última leitura.",
  },
] as const;

/** Each read waits for the test to answer it, in order. */
function mount(lang: "en" | "pt-BR") {
  const waiting: Array<(value: unknown) => void> = [];
  const store = {
    hostRequest: () => new Promise((resolve) => waiting.push(resolve)),
  } as never;
  render(
    <TContext.Provider value={translator(lang)}>
      <TempoPanel store={store} hostId="h1" claudeSessionId="c1" />
    </TContext.Provider>,
  );
  const answer = (index: number, value: unknown) => act(async () => waiting[index]?.(value));
  return { answer, reads: () => waiting.length };
}
const shown = (name: string) => screen.queryAllByText(name, { exact: false }).length > 0;
const refresh = (name: string) =>
  act(async () => {
    const found = screen.queryByRole("button", { name });
    expect(found).not.toBeNull();
    fireEvent.click(found as HTMLElement);
  });

for (const w of LANGS) {
  describe(`TempoPanel, Refresh (${w.lang})`, () => {
    test("Refresh reads the session again and the new tool shows", async () => {
      const { answer, reads } = mount(w.lang);
      await answer(0, { ok: true, data: reading("Read") });
      await settle(() => shown("Read"));
      await refresh(w.refresh);
      expect(reads()).toBe(2);
      await answer(1, { ok: true, data: reading("Read", "Bash") });
      await settle(() => shown("Bash"));
      expect(shown("Read")).toBe(true);
    });

    test("while it reads, the prompts stay and the button is busy", async () => {
      const { answer } = mount(w.lang);
      await answer(0, { ok: true, data: reading("Read") });
      await settle(() => shown("Read"));
      await refresh(w.refresh);
      expect(shown("Read")).toBe(true);
      const button = screen.queryByRole("button", { name: w.refresh });
      expect(button?.getAttribute("aria-busy")).toBe("true");
      await answer(1, { ok: true, data: reading("Read") });
      await settle(
        () => screen.queryByRole("button", { name: w.refresh })?.getAttribute("aria-busy") === null,
      );
    });

    test("a refused refresh keeps the last reading and says so; the next good one clears the notice", async () => {
      const { answer } = mount(w.lang);
      await answer(0, { ok: true, data: reading("Read") });
      await settle(() => shown("Read"));
      await refresh(w.refresh);
      await answer(1, REFUSED);
      await settle(() => screen.queryByRole("alert") !== null);
      expect(screen.queryByRole("alert")?.textContent).toContain(w.failed);
      expect(screen.queryByRole("alert")?.textContent).toContain(w.last);
      expect(shown("Read")).toBe(true);
      await refresh(w.refresh);
      await answer(2, { ok: true, data: reading("Read", "Bash") });
      await settle(() => shown("Bash"));
      expect(screen.queryByRole("alert")).toBeNull();
    });

    test("a refresh answer that comes after the session changed does not show on the new one", async () => {
      const waiting: Array<(value: unknown) => void> = [];
      const store = {
        hostRequest: () => new Promise((resolve) => waiting.push(resolve)),
      } as never;
      const ui = (id: string) => (
        <TContext.Provider value={translator(w.lang)}>
          <TempoPanel store={store} hostId="h1" claudeSessionId={id} />
        </TContext.Provider>
      );
      const view = render(ui("a"));
      await act(async () => waiting[0]?.({ ok: true, data: reading("Read") }));
      await settle(() => shown("Read"));
      await refresh(w.refresh);
      view.rerender(ui("b"));
      await act(async () => waiting[1]?.({ ok: true, data: reading("Late") }));
      expect(shown("Late")).toBe(false);
      await act(async () => waiting[2]?.({ ok: true, data: reading("Fresh") }));
      await settle(() => shown("Fresh"));
      expect(shown("Late")).toBe(false);
    });
  });
}
