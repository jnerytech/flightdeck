import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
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
