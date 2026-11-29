import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const { settle } = await import("../wait.ts");
const screen = liveScreen(within);
const { WorkflowsPage } = await import("../../src/features/workflows/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

/**
 * A workflow's name and its check commands come from files: either can be one long word with no
 * space, which runs past the card on a 360 px window. happy-dom has no layout, so the test reads the
 * classes that let the text break (or shrink inside its row).
 */
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const SHRINKS = /\bmin-w-0\b/;
const NAME = `release-and-publish-${"very-long-workflow-name-".repeat(4)}final`;
const COMMAND = `bun run ${"scripts/some-very-long-directory-name/".repeat(3)}check-everything.ts`;

const WORKFLOW = { name: NAME, hash: "h", trusted: false, checks: [COMMAND], errors: [] };
const NO_HOSTS = { hosts: [] };

describe.each(["en", "pt-BR"] as const)("the workflows page's long text (%s)", (lang) => {
  async function open() {
    const store = {
      hostCommand: async () => ({ workflows: [WORKFLOW] }),
      getState: () => NO_HOSTS,
      subscribe: () => () => {},
    };
    await act(async () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <WorkflowsPage store={store as never} hostId="h1" projectId="p1" projectName="app" />
        </TContext.Provider>,
      );
    });
  }

  test("a long check command breaks inside the workflow's card", async () => {
    await open();
    const command = screen.queryByText(COMMAND);
    expect({
      shown: command !== null,
      breaks: BREAKS.test(command?.getAttribute("class") ?? ""),
    }).toEqual({ shown: true, breaks: true });
  });

  test("the Trust button of a long name wraps inside the card and the trusted line breaks", async () => {
    const t = translator(lang);
    const store = {
      hostCommand: async (_host: string, type: string) =>
        type === "workflow.trust" ? { trusted: true } : { workflows: [WORKFLOW] },
      getState: () => NO_HOSTS,
      subscribe: () => () => {},
    };
    await act(async () => {
      render(
        <TContext.Provider value={t}>
          <WorkflowsPage store={store as never} hostId="h1" projectId="p1" projectName="app" />
        </TContext.Provider>,
      );
    });
    const trust = screen.queryByRole("button", { name: t("workflowsUi.trust", { name: NAME }) });
    expect({
      shown: trust !== null,
      wraps: trust?.hasAttribute("data-name-button"),
      breaks: BREAKS.test(trust?.getAttribute("class") ?? ""),
    }).toEqual({ shown: true, wraps: true, breaks: true });
    await act(async () => {
      fireEvent.click(trust as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(
        screen.queryByRole("button", { name: t("workflowsUi.trustConfirm") }) as HTMLElement,
      );
    });
    await settle(() => screen.queryByText(t("workflowsUi.trustDone", { name: NAME })) !== null);
    const done = screen.queryByText(t("workflowsUi.trustDone", { name: NAME }));
    expect(BREAKS.test(done?.getAttribute("class") ?? "")).toBe(true);
  });

  test("a long workflow name breaks and shrinks inside the card's header", async () => {
    await open();
    const name = screen.queryByText(NAME);
    const classes = name?.getAttribute("class") ?? "";
    expect({
      shown: name !== null,
      breaks: BREAKS.test(classes),
      shrinks: SHRINKS.test(classes),
    }).toEqual({ shown: true, breaks: true, shrinks: true });
  });
});
