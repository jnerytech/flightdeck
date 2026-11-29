import { afterEach, describe, expect, spyOn, test } from "bun:test";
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
const prompt = (items: TelemetryItem[]): TelemetryPrompt => ({
  promptId: "p1",
  startedAt: 1000,
  endedAt: 2000,
  costUsd: 0,
  waitMs: 0,
  items,
});

const REFUSED = { ok: false, code: "not_found", message: "no such session" } as const;
const answered = (data: { prompts: TelemetryPrompt[] } | null) =>
  data ? { ok: true, data } : REFUSED;

/** A host that answers `telemetry.session` from a queue (null: a refusal); the last answer repeats. */
function host(answers: Array<{ prompts: TelemetryPrompt[] } | null>) {
  return {
    hostRequest: async () =>
      answered(answers.length > 1 ? (answers.shift() ?? null) : (answers[0] ?? null)),
  } as never;
}

function show(store: never, lang: "en" | "pt-BR") {
  render(
    <TContext.Provider value={translator(lang)}>
      <TempoPanel store={store} hostId="h1" claudeSessionId="c1" />
    </TContext.Provider>,
  );
}

const LANGS = [
  {
    lang: "en",
    empty: "No timing data for this session.",
    failed: "Could not read the timing of this session:",
    retry: "Try again",
    notFound: "Not found on the host.",
  },
  {
    lang: "pt-BR",
    empty: "Sem dados de tempo para esta sessão.",
    failed: "Não foi possível ler o tempo desta sessão:",
    retry: "Tentar de novo",
    notFound: "Não encontrado no host.",
  },
] as const;

for (const w of LANGS) {
  describe(`TempoPanel (issue #4070), ${w.lang}`, () => {
    test("a refused call shows an error and Try again, never the empty text; a retry that answers with no prompts shows the empty text", async () => {
      show(host([null, { prompts: [] }]), w.lang);
      await settle(() => screen.queryByRole("alert") !== null);
      expect(screen.queryByRole("alert")?.textContent).toContain(w.failed);
      expect(screen.queryByText(w.empty, { exact: false })).toBeNull();
      const retry = screen.queryByRole("button", { name: w.retry });
      expect(retry).not.toBeNull();
      await act(async () => {
        fireEvent.click(retry as HTMLElement);
      });
      await settle(() => screen.queryByText(w.empty, { exact: false }) !== null);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    test("a refused read says why in the panel and sends nothing to the app banner (#4745)", async () => {
      let banner = 0;
      const store = {
        hostCommand: async () => {
          banner += 1;
          return null;
        },
        hostRequest: async () => ({ ok: false, code: "not_found", message: "no such session" }),
      } as never;
      show(store, w.lang);
      await settle(() => screen.queryByRole("alert") !== null);
      expect(screen.queryAllByRole("alert")).toHaveLength(1);
      expect(screen.queryByRole("alert")?.textContent).toContain(w.failed);
      expect(screen.queryByRole("alert")?.textContent).toContain(w.notFound);
      expect(banner).toBe(0);
    });

    test("a retry keeps the error and its button until the host answers, so the focus stays", async () => {
      let answer: (value: { prompts: TelemetryPrompt[] }) => void = () => {};
      let calls = 0;
      const store = {
        hostRequest: () => {
          calls += 1;
          return calls === 1
            ? Promise.resolve(REFUSED)
            : new Promise((resolve) => {
                answer = (data) => resolve({ ok: true, data });
              });
        },
      } as never;
      show(store, w.lang);
      await settle(() => screen.queryByRole("alert") !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: w.retry }) as HTMLElement);
      });
      expect(screen.queryByRole("alert")).not.toBeNull();
      expect(screen.queryByRole("button", { name: w.retry })).not.toBeNull();
      await act(async () => answer({ prompts: [] }));
      await settle(() => screen.queryByText(w.empty, { exact: false }) !== null);
    });

    // #4799: Try again removes the button that was pressed, so the focus must stay in the panel, not drop to the body.
    test("after Try again reads the prompts, the focus is in the panel", async () => {
      show(host([null, { prompts: [prompt([tool(1000, "Bash")])] }]), w.lang);
      await settle(() => screen.queryByRole("alert") !== null);
      const retry = screen.queryByRole("button", { name: w.retry }) as HTMLElement;
      retry.focus();
      await act(async () => {
        fireEvent.click(retry);
      });
      await settle(() => screen.queryByRole("alert") === null);
      const region = screen.queryByRole("region");
      expect(region).not.toBeNull();
      // The first control of the list (Refresh, #5028), inside the section, not the page body.
      expect(region?.contains(document.activeElement)).toBe(true);
      expect(document.activeElement === document.body).toBe(false);
    });

    test("a slow answer for the session just left does not show on the new one", async () => {
      const waiting: Array<(value: { prompts: TelemetryPrompt[] }) => void> = [];
      const store = {
        hostRequest: () =>
          new Promise((resolve) => {
            waiting.push((data) => resolve({ ok: true, data }));
          }),
      } as never;
      const ui = (id: string) => (
        <TContext.Provider value={translator(w.lang)}>
          <TempoPanel store={store} hostId="h1" claudeSessionId={id} />
        </TContext.Provider>
      );
      const view = render(ui("a"));
      view.rerender(ui("b"));
      await act(async () => waiting[1]?.({ prompts: [] }));
      await settle(() => screen.queryByText(w.empty, { exact: false }) !== null);
      await act(async () => waiting[0]?.({ prompts: [prompt([tool(5, "Slow")])] }));
      expect(screen.queryByText("Slow", { exact: false })).toBeNull();
      expect(screen.queryByText(w.empty, { exact: false })).not.toBeNull();
    });

    test("an answer with no prompts shows the empty text and no error", async () => {
      show(host([{ prompts: [] }]), w.lang);
      await settle(() => screen.queryByText(w.empty, { exact: false }) !== null);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    test("two calls of one tool in the same millisecond both show and share no React key", async () => {
      const errors = spyOn(console, "error").mockImplementation(() => {});
      try {
        show(host([{ prompts: [prompt([tool(5, "Read"), tool(5, "Read")])] }]), w.lang);
        await settle(() => screen.queryAllByText("Read", { exact: false }).length > 0);
        expect(screen.queryAllByText("Read", { exact: false })).toHaveLength(2);
        const warned = errors.mock.calls.some((call) => String(call[0]).includes("same key"));
        expect(warned).toBe(false);
      } finally {
        errors.mockRestore();
      }
    });

    // Issue #4959: a long tool name has no break point, so it must be allowed to wrap inside the panel at 360 px.
    test("a step with a long unbroken tool name may wrap inside the panel", async () => {
      const long = "mcp__plugin_github_github__list_pull_requests_with_reviews_and_checks";
      const permission: TelemetryItem = {
        ...tool(6, long),
        kind: "permission",
        decision: "accept",
        source: "user_temporary",
        durationMs: null,
      };
      show(host([{ prompts: [prompt([tool(5, long), permission])] }]), w.lang);
      await settle(() => screen.queryAllByText(long, { exact: false }).length === 2);
      const wraps = screen
        .queryAllByText(long, { exact: false })
        .map((step) => step.className.split(" ").includes("wrap-anywhere"));
      expect(wraps).toEqual([true, true]);
    });
  });
}
