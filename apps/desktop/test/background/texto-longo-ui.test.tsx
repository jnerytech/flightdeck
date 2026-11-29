import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { BgPanel } = await import("../../src/features/background/bg-panel.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

/**
 * What a background session waits for can be a path or a command with no space in it: it runs past
 * the panel on a 360 px window (#4676). happy-dom has no layout, so the test reads the classes that
 * let it break.
 */
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const LONG = `${"/var/lib/some-very-long-directory-name/".repeat(4)}file.lock`;

const SESSION = {
  id: "7c5dcf5d",
  name: "faxina",
  cwd: "/work/app",
  state: "blocked",
  status: "waiting",
  waitingFor: LONG,
  pid: 4242,
  claudeSessionId: "c1",
  startedAt: 1_793_534_400_000,
  costUsd: 0.5,
};

describe.each(["en", "pt-BR"] as const)("the background panel's long text (%s)", (lang) => {
  test("what the session waits for breaks inside the panel", () => {
    const state = { background: { h: { supported: true, sessions: [SESSION] } }, hosts: [] };
    const store = {
      getState: () => state,
      subscribe: () => () => {},
    } as unknown as AppStore;
    render(
      <TContext.Provider value={translator(lang)}>
        <BgPanel store={store} hostId="h" claudeSessionId="c1" />
      </TContext.Provider>,
    );
    const line = screen.queryByText(new RegExp(LONG.replaceAll(/[/.]/g, String.raw`\$&`)));
    expect({
      shown: line !== null,
      breaks: BREAKS.test(line?.getAttribute("class") ?? ""),
    }).toEqual({ shown: true, breaks: true });
  });
});
