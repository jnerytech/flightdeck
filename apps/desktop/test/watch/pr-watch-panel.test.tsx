import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { PrWatchPanel } = await import("../../src/features/watch/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

/**
 * A reason, a summary or a path with no space in it runs past the card on a 360 px window (#5300).
 * happy-dom has no layout, so the test reads the classes that let it break.
 */
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const LONG = `${"/var/lib/some-very-long-directory-name/".repeat(4)}file.lock`;
const OTHER = `${"/srv/another-long-directory-name/".repeat(4)}lib.so`;
const escaped = (text: string) => new RegExp(text.replaceAll(/[/.]/g, String.raw`\$&`));

type Watch = Record<string, unknown>;

/** A store stand-in with one watch the test can change: the panel reads it as it would the app's. */
function open(lang: "en" | "pt-BR", first: Watch) {
  let state = {
    watches: { "h/c": first },
    hosts: [{ id: "h", hostInfo: { features: ["watch.extend", "watch.resolveHeld"] } }],
  };
  const listeners = new Set<() => void>();
  const store = {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    prWatch: {
      load: async () => {},
      set: async () => {},
      extend: async () => {},
      resolveHeld: async () => {},
    },
  } as unknown as AppStore;
  render(
    <TContext.Provider value={translator(lang)}>
      <PrWatchPanel store={store} hostId="h" cardId="c" />
    </TContext.Provider>,
  );
  return {
    change: async (next: Watch) => {
      state = { ...state, watches: { "h/c": next } };
      await act(async () => {
        for (const listener of listeners) listener();
      });
    },
  };
}

const base = { cardId: "c", enabled: true, status: "watching", reason: null, rounds: [] };
const breaks = (text: string) => {
  const line = screen.queryByText(escaped(text));
  return { shown: line !== null, breaks: BREAKS.test(line?.getAttribute("class") ?? "") };
};

describe.each(["en", "pt-BR"] as const)("the watch panel's long text (%s)", (lang) => {
  test("the reason that needs you breaks inside the panel (#5300)", () => {
    open(lang, { ...base, status: "needs_you", reason: LONG });
    expect(breaks(LONG)).toEqual({ shown: true, breaks: true });
  });

  test("a held round's summary and outside paths break inside the panel (#5300)", () => {
    const round = {
      id: "r1",
      n: 1,
      status: "held",
      summary: `fixed ${OTHER}`,
      drift: { outside: [LONG], churn: 3, limit: 100 },
    };
    open(lang, { ...base, rounds: [round] });
    expect({ summary: breaks(`fixed ${OTHER}`), outside: breaks(LONG) }).toEqual({
      summary: { shown: true, breaks: true },
      outside: { shown: true, breaks: true },
    });
  });
});

describe.each([
  ["en", "Watching the PR", "Needs you: build is red"],
  ["pt-BR", "Vigiando o PR", "Precisa de você: build is red"],
] as const)("the watch panel's state is said to a screen reader (%s)", (lang, watching, needs) => {
  const said = () =>
    screen
      .queryAllByRole("status")
      .map((n) => n.textContent)
      .join(" ");

  test("a change from watching to needing you reaches the status region (#5301)", async () => {
    const panel = open(lang, base);
    expect(said()).toContain(watching);
    await panel.change({ ...base, status: "needs_you", reason: "build is red" });
    await settle(() => said().includes(needs));
    expect(said()).toContain(needs);
  });

  test("a watch that is off says nothing (#5301)", () => {
    open(lang, { ...base, enabled: false });
    expect(said()).toBe("");
  });
});
