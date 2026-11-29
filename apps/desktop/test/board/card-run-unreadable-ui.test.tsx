import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore, sessionKey } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { CardDetail } = await import("../../src/features/board/card-detail.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: { unreadable: "The run could not be read.", retry: "Try again", gate: "Ship it?" },
  "pt-BR": {
    unreadable: "Não foi possível ler a execução.",
    retry: "Tentar de novo",
    gate: "Ship it?",
  },
} as const;

const card = {
  id: "c1",
  projectId: "p1",
  title: "Cart screen",
  description: "",
  column: "in_progress",
  columnLocked: false,
  position: 1,
  slug: "cart",
  branch: "fd/cart",
  worktreePath: null,
  prUrl: null,
  prState: null,
  checksState: null,
  queued: false,
  sessionId: null,
  sessionStatus: null,
  notice: null,
  discarded: false,
  runs: [],
  workflowRunId: "r1",
  arenaOf: null,
  variant: null,
  arenaVariants: 0,
  issueRef: null,
  issueExternal: false,
  queueReason: null,
  quotaUntil: null,
  createdAt: "2026-11-08T12:00:00.000Z",
  updatedAt: "2026-11-08T12:00:00.000Z",
} as never;

const waitingRun = {
  id: "r1",
  cardId: "c1",
  workflowName: "ship",
  workflowHash: "h",
  status: "waiting",
  statusReason: null,
  budget: {},
  usage: { turns: 0, minutes: 0, costUsd: 0 },
  inputs: {},
  startedAt: "2026-11-08T12:00:00.000Z",
  endedAt: null,
  steps: [
    {
      stepId: "approve",
      attempt: 1,
      type: "gate",
      status: "waiting",
      message: "Ship it?",
      output: null,
      sessionId: null,
      usage: null,
      startedAt: "2026-11-08T12:01:00.000Z",
      endedAt: null,
    },
  ],
  quotaUntil: null,
} as never;

/** The card page over a host that answers `run.get` with `answer`: a refusal, or the run once it reads. */
function open(lang: Lang, answer: () => unknown) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const asked: string[] = [];
  // The page may ask through either call: `hostCommand` gives null on a refusal, `hostRequest` gives it.
  const answered = (type: string) => {
    asked.push(type);
    return type === "run.get" ? (answer() as { ok: boolean; data?: unknown }) : { ok: false };
  };
  store.hostCommand = (async (_host: string, type: string) => {
    const result = answered(type);
    return result.ok ? (result.data ?? null) : null;
  }) as never;
  store.hostRequest = (async (_host: string, type: string) => answered(type)) as never;
  const put = (patch: object) =>
    act(async () => {
      (store as unknown as { update(patch: object): void }).update(patch);
    });
  render(
    <TContext.Provider value={store.i18n.t}>
      <CardDetail
        store={store}
        hostId="h1"
        cardId="c1"
        onOpenSettings={() => {}}
        onOpenWorkflows={() => {}}
        onBack={() => {}}
        onOpenCard={() => {}}
      />
    </TContext.Provider>,
  );
  return { asked, put };
}

/** The failure block says it, and the host's reason follows in the same alert. */
const unreadable = (lang: Lang) =>
  (screen.queryByRole("alert")?.textContent ?? "").includes(WORDS[lang].unreadable);

describe.each(["en", "pt-BR"] as const)("a run the host refuses to read (%s)", (lang) => {
  test("the card says the run could not be read, with the host's reason, and Try again asks again (#4654)", async () => {
    let refuse = true;
    const { asked, put } = open(lang, () =>
      refuse ? { ok: false, code: "unavailable", message: "disk gone" } : { ok: true, data: {} },
    );
    await put({ cards: { [sessionKey("h1", "c1")]: card } });
    await settleMaybe(() => unreadable(lang));
    const shown = {
      notice: unreadable(lang),
      reason: (screen.queryByRole("alert")?.textContent ?? "").includes("disk gone"),
    };
    refuse = false;
    const retry = screen.queryByRole("button", { name: WORDS[lang].retry });
    await act(async () => {
      if (retry) fireEvent.click(retry);
    });
    await settleMaybe(() => asked.filter((t) => t === "run.get").length === 2);
    await settleMaybe(() => !unreadable(lang));
    expect({
      shown,
      retryShown: retry !== null,
      asks: asked.filter((t) => t === "run.get").length,
      cleared: !unreadable(lang),
    }).toEqual({
      shown: { notice: true, reason: true },
      retryShown: true,
      asks: 2,
      cleared: true,
    });
  });

  test("a run the store already holds shows as before, with no notice", async () => {
    const { asked, put } = open(lang, () => ({ ok: true, data: {} }));
    await put({
      cards: { [sessionKey("h1", "c1")]: card },
      runs: { [sessionKey("h1", "r1")]: waitingRun },
    });
    await settle(() => asked.includes("run.get"));
    expect({
      notice: unreadable(lang),
      gate: screen.queryByText(WORDS[lang].gate) !== null,
    }).toEqual({ notice: false, gate: true });
  });
});
