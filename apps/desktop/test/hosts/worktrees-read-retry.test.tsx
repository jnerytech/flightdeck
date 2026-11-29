import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostWorktrees } = await import("../../src/features/hosts/host-worktrees.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #5031: the banner's Try again re-sends a command and drops its answer. The panel has its own retry (the error
 * state's Try again and Scan again), so a refused `worktree.list` must not raise the banner's.
 */
test("the first read and Scan again send worktree.list with the banner retry off", async () => {
  const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang("en");
  const options: unknown[] = [];
  store.hostCommand = (async (_host: string, type: string, _payload: unknown, opts?: unknown) => {
    if (type === "worktree.list") options.push(opts);
    return { worktrees: [], disks: [] };
  }) as never;
  const host = {
    id: "h1",
    name: "pc",
    status: "online",
    hostInfo: { daemonVersion: "x", features: ["worktrees"] },
    sessions: [],
  };
  render(
    <TContext.Provider value={store.i18n.t}>
      <HostWorktrees store={store} host={host as never} />
    </TContext.Provider>,
  );
  expect(await settleMaybe(() => options.length === 1, 3000)).toBe(true);
  expect(
    await settleMaybe(() => screen.queryByRole("button", { name: "Scan again" }) !== null),
  ).toBe(true);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));
  });
  expect(await settleMaybe(() => options.length === 2, 3000)).toBe(true);
  expect(options).toEqual([{ retry: false }, { retry: false }]);
});
