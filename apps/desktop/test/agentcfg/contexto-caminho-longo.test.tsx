import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentContext } = await import("../../src/features/agentcfg/agent-context.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** Issue #5367: a source's path wraps in its row, so the end of it, which names the file, is never cut off. */
const WORDS = {
  en: { title: "Context budget" },
  "pt-BR": { title: "Orçamento de contexto" },
} as const;

const PATH = "/home/demo/flightdeck-web/.claude/rules/a-rule-file-with-a-long-name-for-the-ui.md";

const BUDGET = {
  root: "/home/demo/flightdeck-web/",
  home: "/home/demo/",
  sources: [{ kind: "rules", path: PATH, bytes: 2800, tokens: 700, load: "on-demand" }],
  startTokens: 0,
  memory: {
    limitLines: 200,
    limitBytes: 25_600,
    indexLines: 0,
    indexBytes: 0,
    loadedLines: 0,
    loadedBytes: 0,
    cutBy: null,
    leftOutLines: [],
    leftOutFiles: [],
  },
};

async function mount(lang: Lang) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  s.hostCommand = (async () => BUDGET) as never;
  render(
    <TContext.Provider value={s.i18n.t}>
      <AgentContext store={s} hostId="h1" projectId="p1" />
    </TContext.Provider>,
  );
  await act(async () => {});
  return WORDS[lang];
}

describe.each(["en", "pt-BR"] as const)("the Context tab, a long source path (%s)", (lang) => {
  test("the source's row wraps its path instead of cutting it with an ellipsis", async () => {
    const w = await mount(lang);
    expect(screen.queryByRole("region", { name: w.title })).not.toBeNull();
    const path = screen.queryByText(/a-rule-file-with-a-long-name-for-the-ui\.md$/);
    expect(path).not.toBeNull();
    const title = path?.closest("[data-row-title]");
    expect(title).not.toBeNull();
    const classes = (title?.className ?? "").split(" ");
    expect(classes.includes("truncate")).toBe(false);
    expect(classes.includes("break-words")).toBe(true);
  });
});
