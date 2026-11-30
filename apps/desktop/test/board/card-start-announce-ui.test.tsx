import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { CardRunForm } = await import("../../src/features/board/card-run-form.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const CARD = {
  id: "c1",
  projectId: "p1",
  title: "Cart screen",
  description: "no checklist here",
  column: "backlog",
  validationNote: null,
  sessionId: null,
  queued: false,
  worktreePath: null,
} as never;

/** The card page's run panel; the host accepts every start, or refuses `card.start` when `refuse` is set. */
function setup(language: "en" | "pt-BR", refuse = false) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const starts: string[] = [];
  /** Whether each `card.start` went out with the banner's Retry turned off. */
  const noRetry: boolean[] = [];
  store.hostCommand = (async (
    _host: string,
    type: string,
    _payload: unknown,
    options?: unknown,
  ) => {
    if (type === "workflow.list") return { workflows: [] };
    if (type === "card.start") {
      starts.push(type);
      noRetry.push((options as { retry?: boolean } | undefined)?.retry === false);
      return refuse ? null : {};
    }
    return {};
  }) as never;
  store.hostRequest = (async (_host: string, type: string) => {
    if (type === "card.validationTemplate")
      return { ok: true, data: { text: null, ignored: null } };
    if (type === "card.start") {
      starts.push(type);
      return refuse ? { ok: false, code: "refused", message: "no" } : { ok: true, data: {} };
    }
    return { ok: true, data: {} };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <CardRunForm
        store={store}
        hostId="h1"
        card={CARD}
        features={{ bg: true, watch: false }}
        tab="conversation"
        canMerge={false}
        gateWaiting={false}
        onMerge={() => {}}
        arenaStart={null}
        onDiscarded={() => {}}
        onShowDiff={() => {}}
      />
    </TContext.Provider>,
  );
  const said = () => store.getState().notices.map((notice) => notice.text);
  return { store, starts, noRetry, said };
}

/** Lets a command's answer run through its continuations: microtasks only, no timer. */
const later = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  });

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe.each([
  ["en", "Start", "Start with a workflow or persona…", "Card started: Cart screen"],
  ["pt-BR", "Iniciar", "Iniciar com workflow ou persona…", "Card iniciado: Cart screen"],
] as const)(
  "the card page says when a start is accepted (#5446) in %s",
  (language, start, withItem, text) => {
    test("Start says it, once", async () => {
      const w = setup(language);
      await press(start);
      const spoken = await settleMaybe(() => w.said().length > 0, 1000);
      await later();
      expect(spoken && w.said().join("|") === text).toBe(true);
    });

    test("a failed Start is not left to a Retry that would start the card unseen", async () => {
      const w = setup(language);
      await press(start);
      await settle(() => w.starts.length === 1);
      expect(w.noRetry).toEqual([true]);
    });

    test("a refused Start says nothing of its own", async () => {
      const w = setup(language, true);
      await press(start);
      await settle(() => w.starts.length === 1);
      await later();
      expect(w.said().includes(text)).toBe(false);
    });

    /** Opens the Start with a workflow dialog from the card's menu and presses its Start. */
    const startInDialog = async () => {
      await act(async () => {
        fireEvent.pointerDown(screen.getByRole("button", { name: /Cart screen/ }), {
          button: 0,
          ctrlKey: false,
          pointerType: "mouse",
        });
      });
      await act(async () => {
        fireEvent.click(await screen.findByRole("menuitem", { name: withItem }));
      });
      const dialog = await screen.findByRole("dialog");
      await settle(() => within(dialog).queryByRole("button", { name: start }) !== null);
      await act(async () => {
        fireEvent.click(within(dialog).getByRole("button", { name: start }));
      });
    };

    test("Start in the dialog says it too", async () => {
      const w = setup(language);
      await startInDialog();
      const spoken = await settleMaybe(() => w.said().length > 0, 1000);
      await later();
      expect(spoken && w.said().join("|") === text).toBe(true);
    });

    test("a refused Start in the dialog says nothing of its own", async () => {
      const w = setup(language, true);
      await startInDialog();
      await settle(() => w.starts.length === 1);
      await later();
      expect(w.said().includes(text)).toBe(false);
    });
  },
);
