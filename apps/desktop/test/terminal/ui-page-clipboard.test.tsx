import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { act, runCleanups, screen, settle, setup, state } from "./page-setup.tsx";

setDefaultTimeout(30_000);
afterEach(runCleanups);

const says = (text: string) =>
  screen.queryAllByRole("alert").some((node) => node.textContent?.includes(text));

/** `navigator.clipboard.readText` answers with `read` while `run` goes; the clipboard is put back after. */
async function withClipboard(read: () => Promise<string>, run: () => Promise<void> | void) {
  const clipboard = navigator.clipboard as unknown as { readText?: () => Promise<string> };
  const saved = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { ...clipboard, readText: read },
  });
  try {
    await act(async () => {
      await run();
    });
  } finally {
    if (saved) Object.defineProperty(navigator, "clipboard", saved);
  }
}

// Issue #4796: a refused clipboard read was swallowed, so Ctrl+Shift+V did nothing and said nothing.
// A refused copy already says so: the app's copyText answers with an error toast.
describe("terminal-ui: a refused clipboard read is said, not swallowed", () => {
  test("a paste the clipboard refuses says why nothing was pasted", async () => {
    const { x } = await setup();
    await settle(() => state("Ao vivo"));
    await withClipboard(
      () => Promise.reject(new Error("Read permission denied.")),
      () => void x.chord("V"),
    );
    await settle(() => says("Não foi possível ler a área de transferência"));
    expect([
      says("Não foi possível ler a área de transferência"),
      says("Read permission denied."),
    ]).toEqual([true, true]);
    expect(x.pasted).toEqual([]);
  });

  test("the next paste the clipboard accepts takes the line away", async () => {
    const { x } = await setup();
    await settle(() => state("Ao vivo"));
    await withClipboard(
      () => Promise.reject(new Error("Read permission denied.")),
      () => void x.chord("V"),
    );
    await settle(() => says("Não foi possível ler a área de transferência"));
    expect(says("Não foi possível ler a área de transferência")).toBe(true);
    await withClipboard(
      async () => "colado",
      () => void x.chord("V"),
    );
    await settle(() => !says("Não foi possível ler a área de transferência"));
    expect([says("Não foi possível ler a área de transferência"), x.pasted]).toEqual([
      false,
      ["colado"],
    ]);
  });

  test("a terminal that ends takes the line of a refused paste away", async () => {
    const { x, ptys } = await setup();
    await settle(() => state("Ao vivo"));
    await withClipboard(
      () => Promise.reject(new Error("Read permission denied.")),
      () => void x.chord("V"),
    );
    await settle(() => says("Não foi possível ler a área de transferência"));
    expect(says("Não foi possível ler a área de transferência")).toBe(true);
    ptys.spawned[0]?.exit(2);
    await settle(() => state("Encerrado (código 2)"));
    expect(says("Não foi possível ler a área de transferência")).toBe(false);
  });
});
