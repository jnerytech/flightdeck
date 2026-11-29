import { afterEach, describe, expect, test } from "bun:test";
import type { InterruptedSession } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { waiter } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ResumeOfferDialog } = await import("../../src/features/sessions/resume-offer-dialog.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

/**
 * Issue #4849: a resume also sends the continuation text, so a session that two runs of the dialog
 * resume at the same time hears "continue" twice. One session is in one run at a time.
 */
afterEach(() => cleanup());
const settle = waiter(4000);

type Outcome = { ok: true } | { ok: false; reason: string };
type Run = Record<string, Outcome>;

const session = (sessionId: string, name: string): InterruptedSession => ({
  sessionId,
  name,
  cwd: `/work/${name}`,
  persona: null,
  interruptedAt: "2026-11-29T10:00:00.000Z",
  ranMs: 120_000,
  lastRequest: null,
});
const A = session("a", "Alpha");
const B = session("b", "Bravo");
const C = session("c", "Charlie");

/**
 * The dialog over a store whose first run resumes Bravo and refuses Alpha, so Alpha offers Retry;
 * every later run is held until the test answers it.
 */
function open(lang: "en" | "pt-BR" = "en") {
  const asked: string[][] = [];
  const held: Array<{ resolve: (done: Run) => void; reject: (error: Error) => void }> = [];
  const store = {
    sessions: {
      resumeInterrupted: (_host: string, list: InterruptedSession[]) => {
        asked.push(list.map((s) => s.sessionId));
        if (asked.length === 1) {
          return Promise.resolve<Run>({ a: { ok: false, reason: "busy" }, b: { ok: true } });
        }
        return new Promise<Run>((resolve, reject) => held.push({ resolve, reject }));
      },
      snoozeResumeOffer: () => undefined,
      dismissResumeOffer: () => undefined,
    },
  };
  render(
    <TContext.Provider value={translator(lang)}>
      <ResumeOfferDialog
        // biome-ignore lint/suspicious/noExplicitAny: the dialog uses only the three calls above
        store={store as any}
        hostId="h1"
        hostName="alfa"
        sessions={[A, B, C]}
        resumed={[]}
      />
    </TContext.Provider>,
  );
  return { asked, held };
}

const button = (name: string | RegExp) => screen.queryByRole("button", { name }) as HTMLElement;
const press = async (name: string | RegExp) => {
  expect(button(name)).not.toBeNull();
  await act(async () => {
    fireEvent.click(button(name));
  });
};

const tick = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.queryByRole("checkbox", { name }) as HTMLElement);
  });
};

/** Runs the first batch: Bravo resumes, Alpha is refused and offers Retry. */
async function firstRun() {
  const dialog = open();
  await tick("Charlie");
  await press("Resume selected");
  await settle(() => button("Retry Alpha") !== null);
  return dialog;
}

describe("resume-offer-inflight: one session is in one run at a time (issue #4849)", () => {
  test("two quick presses on Retry resume the session once", async () => {
    const { asked } = await firstRun();
    await press("Retry Alpha");
    await press("Retry Alpha");
    expect(asked.slice(1)).toEqual([["a"]]);
  });

  test("Resume selected while a Retry of the same session runs does not resume it again", async () => {
    const { asked } = await firstRun();
    await press("Retry Alpha");
    await press("Resume selected");
    expect(asked.slice(1)).toEqual([["a"]]);
  });

  test("the Retry that runs is busy, and answers again once the run ends", async () => {
    const { asked, held } = await firstRun();
    await press("Retry Alpha");
    const busy = button("Retry Alpha").hasAttribute("disabled");
    await act(async () => {
      held[0]?.resolve({ a: { ok: false, reason: "busy" } });
    });
    await settle(() => !button("Retry Alpha").hasAttribute("disabled"));
    await press("Retry Alpha");
    expect([busy, asked.slice(1)]).toEqual([true, [["a"], ["a"]]]);
  });

  test("two presses in the same event resume the session once", async () => {
    const { asked } = await firstRun();
    await act(async () => {
      fireEvent.click(button("Retry Alpha"));
      fireEvent.click(button("Retry Alpha"));
    });
    expect(asked.slice(1)).toEqual([["a"]]);
  });

  test("a Retry that runs does not stop Resume selected from resuming the other sessions", async () => {
    const { asked } = await firstRun();
    await press("Retry Alpha");
    await tick("Charlie");
    await press("Resume selected");
    expect(asked.slice(1)).toEqual([["a"], ["c"]]);
  });

  test("a run that fails leaves Retry usable again", async () => {
    const { asked, held } = await firstRun();
    await press("Retry Alpha");
    await act(async () => {
      held[0]?.reject(new Error("socket closed"));
    });
    await settle(() => !button("Retry Alpha").hasAttribute("disabled"));
    await press("Retry Alpha");
    expect(asked.slice(1)).toEqual([["a"], ["a"]]);
  });
});
