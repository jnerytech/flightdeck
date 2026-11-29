import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentContext } = await import("../../src/features/agentcfg/agent-context.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/** Issue #5027: two left-out lines with the same text both show and share no React key. */
const LINE = "- [Same](same.md) — a note written twice";
const BUDGET = {
  sources: [],
  startTokens: 7,
  memory: {
    limitLines: 2,
    limitBytes: 25_600,
    indexLines: 4,
    indexBytes: 120,
    loadedLines: 2,
    loadedBytes: 60,
    cutBy: "lines",
    leftOutLines: [LINE, LINE],
    leftOutFiles: [],
  },
};

describe.each(["en", "pt-BR"] as const)("the Context tab, equal left-out lines (%s)", (lang) => {
  test("both lines show and no React key is shared", async () => {
    const errors = spyOn(console, "error").mockImplementation(() => {});
    try {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      await store.i18n.setLang(lang);
      store.hostCommand = (async () => BUDGET) as never;
      render(
        <TContext.Provider value={store.i18n.t}>
          <AgentContext store={store} hostId="h1" projectId="p1" />
        </TContext.Provider>,
      );
      await settle(() => screen.queryAllByText(LINE).length > 0);
      expect(screen.queryAllByText(LINE)).toHaveLength(2);
      const warned = errors.mock.calls.some((call) => String(call[0]).includes("same key"));
      expect(warned).toBe(false);
    } finally {
      errors.mockRestore();
    }
  });
});
