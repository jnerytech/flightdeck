import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const {
  act,
  cleanup,
  fireEvent,
  render,
  within,
  waitFor: rtlWaitFor,
} = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});
const waitFor = <T,>(fn: () => T) => rtlWaitFor(fn, { timeout: 8000 });

async function setup() {
  const d = makeDaemon(cleanups, {});
  const server = d.listen(0, 20);
  const store = new AppStore(memoryPlatform().platform, { baseDelayMs: 10 });
  cleanups.push(() => store.dispose());
  render(<App store={store} />);
  await act(() => store.roster.add({ name: "pc", url: server.url, token: TOKEN }));
  await waitFor(() => expect(screen.queryByLabelText("pc: online")).not.toBeNull());
}

const press = (el: HTMLElement | null) =>
  act(async () => {
    expect(el).not.toBeNull();
    el?.focus();
    if (el) fireEvent.click(el);
  });
describe("host-remove-last-focus: removing the only host does not drop the focus (#4885)", () => {
  test("from the host page, the focus lands on the first-run screen's title", async () => {
    await setup();
    await press(screen.queryByRole("button", { name: "Abrir host pc" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "pc" })).not.toBeNull());
    await press(screen.queryByRole("button", { name: "Remover host" }));
    await press(await waitFor(() => screen.getByRole("button", { name: "Remover host" })));
    const title = await waitFor(() =>
      screen.getByRole("heading", { name: "Conecte seu primeiro host" }),
    );
    await waitFor(() => expect(document.activeElement === title).toBe(true));
  });
});
