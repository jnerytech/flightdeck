import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { interceptWire } from "../fake-host.ts";
import { act, button, click, runCleanups, settle, setup, state } from "./page-setup.tsx";

setDefaultTimeout(30_000);
afterEach(runCleanups);

/** An ended terminal the host now attaches live again: what Reabrir does after a process is restarted. */
async function endedThenLive() {
  const d = await setup();
  await settle(() => state("Ao vivo"));
  d.ptys.spawned[0]?.exit(2);
  await settle(() => state("Encerrado (código 2)"));
  const wait: { release: () => void } = { release: () => {} };
  interceptWire(d.store, d.hostId, async (type, _payload, next) => {
    if (type !== "terminal.attach") return next();
    await new Promise<void>((resolve) => {
      wait.release = resolve;
    });
    return { ...((await next()) as object), exitCode: null };
  });
  return { ...d, wait };
}

// Issue #4791: Reabrir goes away once the terminal is live, and the focus it held fell to the page.
describe("terminal-ui: the focus after Reabrir", () => {
  test("pressing Reabrir and getting a live terminal gives the terminal the focus", async () => {
    const d = await endedThenLive();
    const reopen = button("Reabrir");
    expect(reopen).not.toBeNull();
    reopen?.focus();
    const before = d.x.focuses();
    await click("Reabrir");
    await act(async () => d.wait.release());
    await settle(() => state("Ao vivo"));
    await settle(() => d.x.focuses() > before);
    expect(d.x.focuses()).toBe(before + 1);
    expect(button("Reabrir")).toBeNull();
  });

  test("a person who moved on to another control keeps the focus where it is", async () => {
    const d = await endedThenLive();
    await click("Reabrir");
    button("Fechar terminal")?.focus();
    const before = d.x.focuses();
    await act(async () => d.wait.release());
    await settle(() => state("Ao vivo"));
    expect(d.x.focuses()).toBe(before);
  });

  test("a resync the host asks for does not move the focus", async () => {
    const d = await setup();
    await settle(() => state("Ao vivo"));
    const resets = () => d.x.drawn.filter((entry) => entry === "<reset>").length;
    const before = resets();
    const focused = d.x.focuses();
    // As in the page tests: a slow client passes the host's queue limit, and the host asks to attach again.
    d.ptys.spawned[0]?.emit("a".repeat(600 * 1024));
    await settle(() => d.x.drawn.length > before + 1);
    d.ptys.spawned[0]?.emit("b".repeat(1200 * 1024));
    await settle(() => resets() > before);
    expect(resets()).toBe(before + 1);
    expect(d.x.focuses()).toBe(focused);
  });
});
