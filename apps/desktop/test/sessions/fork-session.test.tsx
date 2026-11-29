import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { SessionView } = await import("../../src/features/sessions/session-view.tsx");
const { forkSession } = await import("../../src/features/sessions/fork-session.ts");
const { emptySession } = await import("../../src/features/sessions/domain/session-state.ts");
const { translator } = await import("../../src/i18n/index.ts");
const { settleMaybe } = await import("../wait.ts");

afterEach(cleanup);

const LANGS = [
  { language: "en" as const, fork: "Fork from here" },
  { language: "pt-BR" as const, fork: "Bifurcar a partir daqui" },
];

const actions = {
  send: async () => {},
  interrupt: async () => {},
  close: async () => {},
  resume: async () => {},
  respond: async () => {},
};

/** A store whose host answers when the test says so (`answer`), and records what was asked and opened. */
function fakeStore() {
  const asked: unknown[] = [];
  const opened: unknown[] = [];
  const waiting: ((value: { sessionId: string } | null) => void)[] = [];
  const store = {
    hostCommand: (_host: string, type: string, payload: unknown) => {
      asked.push({ type, payload });
      return new Promise<{ sessionId: string } | null>((resolve) => {
        waiting.push(resolve);
      });
    },
    router: { push: (route: unknown) => void opened.push(route) },
  };
  return {
    store,
    asked,
    opened,
    answer: (value: { sessionId: string } | null) => {
      for (const resolve of waiting.splice(0)) resolve(value);
    },
  };
}

function show(language: "en" | "pt-BR", host: ReturnType<typeof fakeStore>) {
  const session = {
    ...emptySession(),
    status: "idle" as const,
    items: [
      {
        kind: "assistant" as const,
        seq: 1,
        blocks: [{ type: "text" as const, text: "hello" }],
      },
    ],
  };
  render(
    <SessionView
      t={translator(language)}
      title="s"
      session={session}
      actions={actions}
      fork={() => forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app")}
    />,
  );
}

for (const { language, fork } of LANGS) {
  describe(`fork from here (${language})`, () => {
    test("a second click while the host has not answered sends nothing, and the button is busy (#4762)", async () => {
      const host = fakeStore();
      show(language, host);
      const button = screen.getByRole("button", { name: fork });
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(host.asked).toEqual([
        {
          type: "session.fork",
          payload: { claudeSessionId: "claude-1", cwd: "/work/app", open: "flightdeck" },
        },
      ]);
      expect(button.getAttribute("aria-busy")).toBe("true");
      // The guard is shared by the whole file: let the host answer before the next test.
      await act(async () => host.answer(null));
    });

    test("the answer opens the new session and the button is ready again", async () => {
      const host = fakeStore();
      show(language, host);
      const button = screen.getByRole("button", { name: fork });
      await act(async () => void fireEvent.click(button));
      await act(async () => host.answer({ sessionId: "s2" }));
      expect(host.opened).toEqual([{ name: "session", host: "demo-alfa", id: "s2" }]);
      expect(await settleMaybe(() => button.getAttribute("aria-busy") === null, 1500)).toBe(true);
    });

    test("a refusal opens nothing and the button is ready again", async () => {
      const host = fakeStore();
      show(language, host);
      const button = screen.getByRole("button", { name: fork });
      await act(async () => void fireEvent.click(button));
      await act(async () => host.answer(null));
      expect(host.opened).toHaveLength(0);
      expect(await settleMaybe(() => button.getAttribute("aria-busy") === null, 1500)).toBe(true);
    });
  });
}

describe("fork from here: the guard outlives the button", () => {
  test("a fork asked again for the same session while the host is answering sends nothing (#4762)", async () => {
    const host = fakeStore();
    const first = forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app");
    const again = forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app");
    host.answer({ sessionId: "s2" });
    await Promise.all([first, again]);
    expect(host.asked).toHaveLength(1);
    expect(host.opened).toHaveLength(1);
  });

  test("once the host has answered, the same session can be forked again", async () => {
    const host = fakeStore();
    const first = forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app");
    host.answer({ sessionId: "s2" });
    await first;
    const second = forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app");
    host.answer({ sessionId: "s3" });
    await second;
    expect(host.asked).toHaveLength(2);
  });

  test("another session, or the same transcript on another host, is not held back", async () => {
    const host = fakeStore();
    const jobs = [
      forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app"),
      forkSession(host.store as never, "demo-alfa", "claude-2", "/work/app"),
      forkSession(host.store as never, "demo-beta", "claude-1", "/work/app"),
    ];
    host.answer(null);
    await Promise.all(jobs);
    expect(host.asked).toHaveLength(3);
  });

  test("a refused fork frees the session to be asked again", async () => {
    const host = fakeStore();
    const first = forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app");
    host.answer(null);
    await first;
    const second = forkSession(host.store as never, "demo-alfa", "claude-1", "/work/app");
    host.answer(null);
    await second;
    expect(host.asked).toHaveLength(2);
  });
});
