import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TracePanel } = await import("../../src/features/trace/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

// Issue #5059 audit: the Trace tab shows a tool's title, input and result, and the replay shows the
// same plus the changed files. A word with no space in it did not wrap and ran past the panel at
// 360 px. happy-dom has no layout, so the tests read the classes, like the palette's long-text test.
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-words|break-all|truncate)(?:\s|$)/;
const long = (stem: string) => `${stem}-${"very-long-unbroken-name-".repeat(5)}end`;
const LABEL = long("label");
const INPUT = long("/home/me/input");
const RESULT = long("result");
const PATH = long("/home/me/changed");

const node = (over: object) => ({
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
  ...over,
});

const TRACE = {
  claudeSessionId: "c1",
  costUsd: null,
  durationMs: null,
  costliest: null,
  slowest: null,
  turns: [
    node({
      children: [
        node({
          id: "tool:t1",
          kind: "tool",
          name: "Bash",
          n: null,
          label: LABEL,
          input: INPUT,
          result: RESULT,
        }),
      ],
    }),
  ],
};

function fakeStore() {
  return {
    hostCommand: async () => TRACE,
    hostRequest: async () => ({
      ok: true,
      data: { files: [{ path: PATH, change: "modified" }], insertions: 1, deletions: 0 },
    }),
    getState: () => ({ hosts: [{ id: "h", hostInfo: { features: ["checkpoints"] } }] }),
  } as unknown as AppStore;
}

const show = async (language: "en" | "pt-BR") => {
  render(
    <TContext.Provider value={translator(language)}>
      <TracePanel store={fakeStore()} hostId="h" claudeSessionId="c1" />
    </TContext.Provider>,
  );
  await uiIdle();
};

/** Whether every element showing exactly `text` inside `root` carries a breaking class. */
const breaks = (root: HTMLElement, text: string) => {
  const found = within(root).queryAllByText(text);
  return found.length > 0 && found.every((el) => BREAKS.test(el.getAttribute("class") ?? ""));
};

const press = async (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    if (button) fireEvent.click(button);
  });
};

describe("trace-long-text: a word with no space breaks inside the panel (#5059)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`the tree breaks a tool's title, input and result (${language})`, async () => {
      await show(language);
      const region = screen.queryByRole("region", {
        name: language === "en" ? "Session trace" : "Rastro da sessão",
      });
      expect(region).not.toBeNull();
      if (!region) return;
      expect(breaks(region, `Bash · ${LABEL}`)).toBe(true);
      expect(breaks(region, INPUT)).toBe(true);
      expect(breaks(region, RESULT)).toBe(true);
    });
  }

  test("the replay breaks the step's title, input, result and a changed file's path", async () => {
    await show("en");
    await press("Replay");
    await press("Next");
    const replay = screen.queryByRole("region", { name: "Session replay" });
    expect(replay).not.toBeNull();
    if (!replay) return;
    await settle(() => within(replay).queryAllByText(`${PATH} · modified`).length > 0);
    expect(breaks(replay, `Bash · ${LABEL}`)).toBe(true);
    expect(breaks(replay, INPUT)).toBe(true);
    expect(breaks(replay, RESULT)).toBe(true);
    expect(breaks(replay, `${PATH} · modified`)).toBe(true);
  });
});
