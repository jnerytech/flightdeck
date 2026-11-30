import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, TOKEN } from "../fixtures.ts";
import { legacyDaemon } from "../legacy-daemon.ts";
import { uiIdle, waiter } from "../wait.ts";
import { addedSecret } from "./added-secret.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { VaultPage } = await import("../../src/features/vault/page.tsx");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);

/**
 * #5249: a host name is free text. In the Allowed hosts list of the Edit form a long one with no space
 * cannot shrink inside the flex row and pushes the form past 360 px; the name needs its own `min-w-0` element with a
 * break class (happy-dom has no layout, so the classes are what a test can see).
 */
test("a long host name wraps inside its label in the Allowed hosts list (#5249)", async () => {
  const longName = `host-${"x".repeat(90)}`;
  const { platform } = memoryPlatform();
  const store = new AppStore(platform, { baseDelayMs: 60_000 });
  const daemon = legacyDaemon(cleanups);
  await store.roster.add({ name: longName, url: daemon.url, token: TOKEN });
  await addedSecret(store, { name: "deploy", type: "password", value: "wrap-0123" });
  render(<VaultPage store={store} />);
  await settle(() => store.getState().hosts.length > 0);
  const edit = screen.queryByRole("button", { name: "Editar deploy" });
  expect(edit).not.toBeNull();
  await act(async () => {
    fireEvent.click(edit as HTMLElement);
  });
  await uiIdle();
  // The name sits in an element of its own: a bare text node of a flex row is an anonymous flex item
  // that `min-w-0` cannot reach, and `break-words` alone does not lower its minimum width.
  const name = screen.queryByText(longName);
  expect(name).not.toBeNull();
  const classes = name?.className ?? "";
  expect({
    ownElement: name?.tagName !== "LABEL",
    shrinks: /\bmin-w-0\b/.test(classes),
    breaks: /\bbreak-(words|all)\b/.test(classes),
    // A fieldset has a UA `min-inline-size: min-content`: it must be allowed to shrink too.
    fieldsetShrinks: /\bmin-w-0\b/.test(name?.closest("fieldset")?.className ?? ""),
  }).toEqual({ ownElement: true, shrinks: true, breaks: true, fieldsetShrinks: true });
});
