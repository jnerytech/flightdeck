import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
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
const LONG = "Migrate the billing service to the new invoices API and remove the old webhook";
const idle = { ...emptySession(), status: "idle" as const, cwd: "/work/billing" };
const waiting = { ...idle, pending: ["r1"] };

// The title is one line that ends in an ellipsis: its tooltip is the way to read all of it.
describe("session header: a long title can be read in full", () => {
  test("the wide header's title carries the full text as its tooltip", () => {
    render(<SessionView title={LONG} session={idle} actions={actions} />);
    const title = screen.queryByRole("heading", { name: LONG });
    expect(title?.getAttribute("title")?.startsWith(LONG)).toBe(true);
  });

  test("the folded header's tooltip is the full title, then the folder", () => {
    render(<SessionView title={LONG} session={waiting} actions={actions} />);
    const title = screen.queryByRole("heading", { name: LONG });
    expect(title?.getAttribute("title")?.startsWith(LONG)).toBe(true);
    expect(title?.getAttribute("title")?.includes("/work/billing")).toBe(true);
  });
});
