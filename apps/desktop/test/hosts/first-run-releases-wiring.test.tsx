import { afterEach, describe, expect, test } from "bun:test";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, fireEvent, render, waitFor, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const stores: Array<{ dispose(): unknown }> = [];
afterEach(async () => {
  cleanup();
  for (const store of stores.splice(0)) await store.dispose();
});

describe("first-run-releases-wiring (#5337)", () => {
  test("on the app with no host, the step 1 button opens the project's Releases page", async () => {
    const store = new AppStore(memoryPlatform().platform, { baseDelayMs: 10 });
    stores.push(store);
    const opened: string[] = [];
    store.openLink = (url: string) => void opened.push(url);
    render(<App store={store} />);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: ptBR.welcome.openReleases })).not.toBeNull(),
    );
    fireEvent.click(
      screen.queryByRole("button", { name: ptBR.welcome.openReleases }) as HTMLElement,
    );
    expect(opened).toEqual(["https://github.com/jnerytech/flightdeck/releases"]);
  });
});
