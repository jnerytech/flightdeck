import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { legacyDaemon } from "../legacy-daemon.ts";
import { uiIdle } from "../wait.ts";
import { addedSecret } from "./added-secret.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { VaultPage } = await import("../../src/features/vault/page.tsx");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

/**
 * #4989: a long unbroken name, tag or variable name ran past the row at 360 px and the page scrolled
 * sideways. happy-dom has no layout, so the test reads the class that lets a word break. The value is a
 * placeholder: the row never shows it.
 */
const LONG = `long-${"x".repeat(80)}`;
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b/;

describe("cofre-ui: a secret row with long text (#4989)", () => {
  test("the row breaks a long name, tag and variable name inside itself", async () => {
    const store = new AppStore(memoryPlatform().platform, { baseDelayMs: 60_000 });
    legacyDaemon(cleanups);
    await addedSecret(store, {
      name: LONG,
      type: "env",
      value: `${LONG}=placeholder-not-a-secret`,
      tags: [LONG],
    });
    render(<VaultPage store={store} />);
    await uiIdle();
    const row = screen.queryAllByText(LONG)[0]?.closest("li");
    expect(row).not.toBeNull();
    expect(BREAKS.test(row?.className ?? "")).toBe(true);
  });
});
