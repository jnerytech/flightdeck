import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(30_000);
afterEach(() => cleanup());

// Issue #4730: a refusal without a code is titled by its own message, which can be a path or a name
// with no space in it. The toast is a fixed 20 rem box: the title must break inside it. happy-dom has
// no layout, so the test reads the classes that let the text break and shrink.
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-words|break-all)(?:\s|$)/;
const PATH = `/home/someone/${"very-long-folder-name-".repeat(5)}final`;

test("the title of an error toast breaks inside the toast", async () => {
  const store = new AppStore(memoryPlatform(false, "en-US").platform, { baseDelayMs: 60_000 });
  render(<App store={store} />);
  await act(async () => {
    store.reportError(`Cannot open ${PATH}`);
  });
  const settle = waiter(5000);
  await settle(() => screen.queryAllByRole("alert").length === 1);
  const title = screen.queryByText(`Cannot open ${PATH}`);
  const classes = title?.getAttribute("class") ?? "";
  expect({
    shown: title !== null,
    breaks: BREAKS.test(classes),
    shrinks: /(?:^|\s)min-w-0(?:\s|$)/.test(classes),
  }).toEqual({ shown: true, breaks: true, shrinks: true });
  store.dispose();
});
