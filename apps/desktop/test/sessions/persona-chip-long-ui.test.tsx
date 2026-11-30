import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { unfoldAll } from "../unfold.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { SessionsHub } = await import("../../src/features/sessions/sessions-hub.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #5140: a persona name may hold 60 characters. The chip never shrank, so in the compact line
// (one fixed-height row) and on a card at 360 px it pushed the cost and the actions off the edge.
// happy-dom has no layout: the truncation class and the title that holds the whole name are the proof.
const LONG = "Senior reviewer of the payment gateway and its settlement jobs";

const host = {
  id: "h1",
  name: "alfa",
  url: "ws://x",
  token: "",
  status: "online",
  info: null,
  hostInfo: null,
  latencyMs: null,
  incompatibility: null,
  daemonUpdate: null,
  sessions: [],
};

const session = {
  id: "s1",
  name: "s1",
  cwd: "/work/s1",
  status: "idle",
  permissionMode: "default",
  model: null,
  claudeSessionId: "c-s1",
  lastSeq: 1,
  createdAt: "2026-11-05T10:00:00Z",
  updatedAt: "2026-11-05T10:00:00Z",
  projectKey: "host:alfa:/work/s1",
  persona: { id: "long", name: LONG, icon: null },
};

async function chipOf(lang: "en" | "pt-BR", view: "list" | "cards", density: string) {
  const mem = memoryPlatform(false, lang);
  if (view === "cards") mem.platform.storage.setItem("flightdeck.hubView", "cards");
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const state = {
    ...store.getState(),
    hosts: [host],
    hub: { h1: { managed: [session], history: [] } },
  } as never as ReturnType<typeof store.getState>;
  render(
    <TooltipProvider>
      <SessionsHub
        store={store}
        state={state}
        onOpen={() => {}}
        isOpen={() => false}
        density={density as "compact" | "comfortable"}
      />
    </TooltipProvider>,
  );
  await unfoldAll(act);
  await settle(() => screen.queryByText(LONG) !== null);
  return screen.getByText(LONG);
}

describe("a long persona name stays inside the session row and card (#5140)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    for (const [view, density] of [
      ["list", "compact"],
      ["list", "comfortable"],
      ["cards", "comfortable"],
    ] as const) {
      test(`${lang}: ${view} (${density}): the chip is cut with an ellipsis and its title holds the whole name`, async () => {
        const chip = await chipOf(lang, view, density);
        expect(chip.className.split(" ").includes("truncate")).toBe(true);
        expect(chip.getAttribute("title")).toBe(LONG);
      });
    }
  }
});
