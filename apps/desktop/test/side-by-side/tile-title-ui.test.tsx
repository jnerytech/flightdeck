import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN, waitFor } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore, sessionKey } = await import("../../src/lib/app-store.ts");
const { hubRows } = await import("../../src/features/sessions/domain/hub.ts");
const { useStoreState } = await import("../../src/lib/use-store.ts");
const { SessionTiles } = await import("../../src/features/projects/session-tiles.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

// Issue #4907: the title button of a tile never wrapped, so a long name with no spaces was wider than a
// 360 px tile and pushed the status out of it. It breaks at the tile's edge and may grow to two lines.
const LONG = "refactor-the-session-tile-header-so-that-a-very-long-branch-name-breaks-at-the-edge";

function Live(props: { store: InstanceType<typeof AppStore>; hostId: string; projectKey: string }) {
  const state = useStoreState(props.store);
  return (
    <TContext.Provider value={props.store.i18n.t}>
      <SessionTiles
        store={props.store}
        state={state}
        hostId={props.hostId}
        projectKey={props.projectKey}
        onOpen={() => {}}
      />
    </TContext.Provider>
  );
}

/** One tile of a live session named `name`. */
async function open(lang: "en" | "pt-BR", name: string) {
  const d = makeDaemon(cleanups);
  const server = d.listen();
  const store = new AppStore(memoryPlatform(false, lang).platform, {
    baseDelayMs: 10,
    maxDelayMs: 20,
  });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  const hostId = await store.roster.add({ name: "pc", url: server.url, token: TOKEN });
  await waitFor(() => store.getState().hosts.find((h) => h.id === hostId)?.status === "online");
  const id = (await store.commands.create(hostId, {
    cwd: d.project,
    prompt: "oi",
    name,
  })) as string;
  await waitFor(() => store.getState().sessions[sessionKey(hostId, id)]?.status !== undefined);
  store.subscriptions.select(hostId, null);
  await store.sessionLists.refresh();
  const projectKey = hubRows(store.getState())[0]?.projectKey as string;
  render(<Live store={store} hostId={hostId} projectKey={projectKey} />);
  await waitFor(() => document.querySelector("[data-slot='session-tile']") !== null);
}

/** The body of one `@utility` block. */
function utility(name: string): string {
  const start = css.indexOf(`@utility ${name} {`);
  if (start < 0) return "";
  let depth = 0;
  for (let at = css.indexOf("{", start); at < css.length; at++) {
    if (css[at] === "{") depth++;
    if (css[at] === "}" && --depth === 0) return css.slice(start, at + 1);
  }
  return "";
}

describe("a long session name wraps inside its tile (#4907)", () => {
  test("the title utility lets the button shrink and break, and beats the Button's one-line rule", () => {
    const rules = utility("session-tile-title");
    expect(rules).toMatch(/&:is\(button\)/);
    expect(rules).toMatch(/white-space: normal/);
    expect(rules).toMatch(/overflow-wrap: anywhere/);
    expect(rules).toMatch(/min-width: 0/);
    expect(rules).toMatch(/flex-shrink: 1/);
    expect(rules).toMatch(/height: auto/);
  });

  test("the status beside the title keeps its width while the title wraps", () => {
    expect(utility("session-tile-head")).toMatch(
      /& > :not\(\.session-tile-title\) \{[^}]*flex-shrink: 0/,
    );
  });

  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the title button wears the title utility`, async () => {
      await open(lang, LONG);
      const title = screen.queryByRole("button", { name: new RegExp(LONG) });
      expect(title).not.toBeNull();
      expect((title?.className ?? "").split(/\s+/)).toContain("session-tile-title");
    });
  }
});
