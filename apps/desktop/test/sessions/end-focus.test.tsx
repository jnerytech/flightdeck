import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { SessionView } = await import("../../src/features/sessions/session-view.tsx");
const { emptySession } = await import("../../src/features/sessions/domain/session-state.ts");

afterEach(cleanup);

const actions = {
  send: async () => {},
  interrupt: async () => {},
  close: async () => {},
  resume: async () => {},
  respond: async () => {},
};
// A request waits, so the header is one line and End lives under "Mais ações".
const waiting = {
  ...emptySession(),
  status: "idle" as const,
  pending: ["r1"],
  items: [
    {
      kind: "permission" as const,
      seq: 1,
      requestId: "r1",
      toolName: "Bash",
      input: { command: "npm test" },
    },
  ],
};

describe("End from the folded header keeps the keyboard's place", () => {
  test("Cancel on the End dialog puts the focus on More actions, not on the page", async () => {
    render(<SessionView title="s" session={waiting} actions={actions} />);
    const more = screen.getByRole("button", { name: "Mais ações" });
    fireEvent.click(more);
    fireEvent.click(await screen.findByRole("button", { name: "Encerrar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    const back = await settleMaybe(
      () => screen.queryByRole("alertdialog") === null && document.activeElement === more,
      1500,
    );
    expect(back).toBe(true);
  });
});
