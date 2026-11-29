import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeAssistant, memoryPlatform, seedHosts } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AssistantSettings } = await import("../../src/features/assistant/assistant-settings.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);
const settle = waiter(5000);

// A word with no space in it: a host name, or a model id of a provider that lists a long vendor path.
const WORD = `very-long-unbroken-${"name-".repeat(12)}end`;
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-words|break-all)(?:\s|$)/;
const breaks = (el: Element | null) => BREAKS.test(el?.getAttribute("class") ?? "");

function setup() {
  const mem = memoryPlatform(false, "en");
  const fake = fakeAssistant({
    supported: true,
    models: () => [{ id: `vendor/${WORD}`, label: `vendor/${WORD}`, group: "Vendor" }],
  });
  mem.platform.assistant = fake.assistant;
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: WORD, features: ["assistant"] }]);
  render(<AssistantSettings store={store} t={store.i18n.t} />);
  return store;
}

// Issue #4749 (Settings > Assistant audit): the section sits in a 360 px panel. happy-dom has no layout,
// so the tests read the class that lets the text break.
describe("assistant-settings-long-text: a long unbroken word stays inside the panel", () => {
  test("the privacy line that names the host breaks", () => {
    setup();
    const line = screen.getByText(new RegExp(WORD));
    expect(breaks(line)).toBe(true);
  });

  test("the model in use and the model rows break", async () => {
    const store = setup();
    await act(async () => {
      store.assistant.setPrefs({
        provider: "anthropic",
        models: { anthropic: { quick: `vendor/${WORD}` } },
      });
    });
    await settle(() => screen.queryAllByRole("option").length > 0);
    const inUse = screen.getAllByText(new RegExp(`Model in use: .*${WORD}`))[0] ?? null;
    const row = screen.getAllByRole("option").find((el) => el.textContent?.includes(WORD)) ?? null;
    expect({ inUse: breaks(inUse), row: breaks(row) }).toEqual({ inUse: true, row: true });
  });
});
