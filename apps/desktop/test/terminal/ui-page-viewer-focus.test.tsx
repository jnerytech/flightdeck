import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { act, button, click, runCleanups, screen, settle, setup, state } from "./page-setup.tsx";

setDefaultTimeout(30_000);
afterEach(runCleanups);

/** A live terminal that printed `src/app.ts:2`, clicked: the file is open in the viewer under it. */
async function withViewer() {
  const d = await setup();
  mkdirSync(join(d.project, "src"), { recursive: true });
  writeFileSync(join(d.project, "src", "app.ts"), "one\ntwo\nthree\n");
  await settle(() => state("Ao vivo"));
  d.x.showLines("Edited src/app.ts:2");
  await act(async () => {
    await d.x.clickPath(1);
  });
  const open = () => screen.queryByRole("region", { name: "Arquivo src/app.ts" }) !== null;
  await settle(open);
  expect(open()).toBe(true);
  return { ...d, open };
}

// Issue #5086: Fechar takes the viewer, and the focus it held, off the page: the keys went nowhere.
describe("terminal-ui: the focus after Fechar on a file opened from the output", () => {
  test("Fechar gives the terminal the focus, so the next keys go to the shell", async () => {
    const d = await withViewer();
    button("Fechar")?.focus();
    const before = d.x.focuses();
    await click("Fechar");
    await settle(() => !d.open());
    expect([d.open(), d.x.focuses() - before]).toEqual([false, 1]);
  });

  test("a person who moved to another control keeps the focus where it is", async () => {
    const d = await withViewer();
    const other = button("Fechar terminal");
    other?.focus();
    const before = d.x.focuses();
    await click("Fechar");
    await settle(() => !d.open());
    expect([d.open(), d.x.focuses() - before]).toEqual([false, 0]);
  });
});
