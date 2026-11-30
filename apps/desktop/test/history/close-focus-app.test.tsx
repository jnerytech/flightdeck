import { afterEach, describe, expect, test } from "bun:test";
import {
  assistantLine,
  userLine,
  writeTranscript,
} from "../../../daemon/test/support/history-helpers.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});
const settle = waiter(4000);

// #5431: the screen that holds the list and the reader must hand the closed session to the list.
describe("Esc on an open transcript puts the focus on its row in the history list (#5431)", () => {
  test("the row of the closed session has the focus", async () => {
    const d = makeDaemon(cleanups);
    const at = (i: number) => new Date(Date.UTC(2026, 8, 1, 10, 0, i)).toISOString();
    for (const id of ["um", "dois"]) {
      writeTranscript(d.historyRoot, "-p", id, [
        userLine({ uuid: `${id}-0`, text: `pergunta ${id}`, cwd: d.project, ts: at(0) }),
        assistantLine({ uuid: `${id}-1`, text: `resposta ${id}`, cwd: d.project, ts: at(1) }),
      ]);
    }
    await d.history.scan();
    const server = d.listen();
    const store = new AppStore(memoryPlatform().platform, { baseDelayMs: 60_000 });
    render(<App store={store} />);
    await act(async () => {
      await store.roster.add({ name: "alfa", url: server.url, token: TOKEN });
    });
    await settle(() => store.getState().hosts[0]?.status === "online");
    const host = store.getState().hosts[0]?.id ?? "";
    await act(async () => store.router.push({ name: "history", host }));
    // The helper's folder is a temp one, so the runs count as automated and start hidden.
    await settle(() => screen.queryByRole("button", { name: "Mostrar" }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: "Mostrar" }) as HTMLElement);
    });
    await settle(() => screen.queryAllByText(/pergunta/).length === 2);
    const row = screen.queryAllByText(/pergunta dois/)[0]?.closest("button") ?? null;
    expect(row).not.toBeNull();
    await act(async () => {
      // A real click focuses the row it presses; the reader that opens then takes the focus away.
      row?.focus();
      fireEvent.click(row as HTMLElement);
    });
    await settle(() => screen.queryByRole("log", { name: "Transcrição" }) !== null);
    // The person is using the reader's own controls when they press Esc.
    await settle(() => screen.queryByRole("button", { name: "Continuar no Flightdeck" }) !== null);
    const inside = screen.queryByRole("button", { name: "Continuar no Flightdeck" });
    expect(inside).not.toBeNull();
    await act(async () => inside?.focus());
    await act(async () => {
      fireEvent.keyDown(screen.queryByRole("log", { name: "Transcrição" }) as HTMLElement, {
        key: "Escape",
      });
    });
    await settle(() => screen.queryByRole("log", { name: "Transcrição" }) === null);
    const again = () => screen.queryAllByText(/pergunta dois/)[0]?.closest("button") ?? null;
    await settle(() => again() !== null);
    await settle(() => document.activeElement === again());
    expect(document.activeElement === again()).toBe(true);
  });
});
