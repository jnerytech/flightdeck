import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { WorkflowsPage } = await import("../../src/features/workflows/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

/** One state for every read: a new object each time would never settle. */
const NO_HOSTS = { hosts: [] };

const WORKFLOW = { name: "feature", hash: "h", trusted: true, checks: [], errors: [] };

/** The page, its read held until `answer` is called; returns the polite live regions on the page before that. */
async function setup(lang: "en" | "pt-BR") {
  let answer: (workflows: unknown[]) => void = () => undefined;
  const read = new Promise<unknown>((done) => {
    answer = (workflows) => done({ workflows });
  });
  const store = { hostCommand: () => read, getState: () => NO_HOSTS, subscribe: () => () => {} };
  await act(async () => {
    render(
      <TContext.Provider value={translator(lang)}>
        <WorkflowsPage store={store as never} hostId="h1" projectId="p1" projectName="app" />
      </TContext.Provider>,
    );
  });
  const before = Array.from(document.querySelectorAll('[aria-live="polite"]'));
  return {
    before,
    answer: (workflows: unknown[]) =>
      act(async () => {
        answer(workflows);
        await read;
      }),
  };
}

describe.each([
  ["en", "No workflows on the base branch yet."],
  ["pt-BR", "Nenhum workflow na branch base ainda."],
] as const)("the Workflows page announces an empty list (#5461) in %s", (lang, empty) => {
  test("the empty text appears inside a polite live region that was on the page before it", async () => {
    const w = await setup(lang);
    await w.answer([]);
    const text = screen.queryByText(empty);
    expect(text).not.toBeNull();
    const region = text?.closest('[aria-live="polite"]') ?? null;
    expect(region !== null && w.before.includes(region)).toBe(true);
  });

  test("a project with workflows says nothing new", async () => {
    const w = await setup(lang);
    await w.answer([WORKFLOW]);
    expect(screen.queryByText(empty) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(w.before.some((region) => (region.textContent ?? "") !== "")).toBe(false);
  });
});
