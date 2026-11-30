import { afterEach, describe, expect, test } from "bun:test";
import type { Card, RunState } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { RunPanel } = await import("../../src/features/runenv/run-panel.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const LONG = `web-${"with-a-very-long-name-".repeat(4)}that-never-ends`;
const ERROR = `run.0.cmd: /${"deep/".repeat(40)}`;
const BREAKS = /\b(?:wrap-anywhere|break-all)\b/;

const state: RunState = {
  cardId: "c1",
  status: "running",
  setup: "done",
  setupTerminalId: null,
  ports: {},
  processes: [
    {
      name: LONG,
      terminalId: "t1",
      status: "running",
      exitCode: null,
      url: "http://127.0.0.1:3000",
      ready: "ready",
    },
  ],
  error: null,
};

async function open(lang: "en" | "pt-BR", errors: string[]) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  await store.i18n.setLang(lang);
  store.runEnv.config = (async () => ({
    exists: true,
    hash: "h",
    trusted: true,
    errors,
    config: { exclusive: false, setup: null, run: [], ports: [] },
  })) as unknown as typeof store.runEnv.config;
  store.runEnv.updated("h", state);
  render(
    <TContext.Provider value={store.i18n.t}>
      <RunPanel store={store} hostId="h" card={{ id: "c1", projectId: "p" } as Card} />
    </TContext.Provider>,
  );
  await settle(
    () => screen.queryByRole("list", { name: store.i18n.t("runEnv.processes") }) !== null,
  );
  return store.i18n.t;
}

/** A button whose label holds a name the person chose wraps it: the `wrap-button` utility (#4269). */
const wraps = (el: HTMLElement | null) => /\bwrap-button\b/.test(el?.getAttribute("class") ?? "");

describe.each(["en", "pt-BR"] as const)(
  "run-panel-wrap-ui: a long run.yaml word breaks inside the panel (#5295, %s)",
  (language) => {
    test("a run.yaml error breaks a long path", async () => {
      await open(language, [ERROR]);
      const line = screen.queryByText(ERROR);
      expect({
        shown: line !== null,
        breaks: BREAKS.test(line?.getAttribute("class") ?? ""),
      }).toEqual({
        shown: true,
        breaks: true,
      });
    });

    test("a long process name breaks, and its log and preview buttons may wrap", async () => {
      const t = await open(language, []);
      const name = screen.queryByText(LONG);
      const log = screen.queryByRole("button", { name: t("runEnv.viewLog", { name: LONG }) });
      const preview = screen.queryByRole("button", {
        name: t("runEnv.openPreview", { name: LONG }),
      });
      expect({
        nameBreaks: BREAKS.test(name?.getAttribute("class") ?? ""),
        logWraps: wraps(log),
        previewWraps: wraps(preview),
      }).toEqual({ nameBreaks: true, logWraps: true, previewWraps: true });
    });
  },
);
