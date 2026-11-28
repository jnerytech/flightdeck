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
const session = { ...emptySession(), status: "idle" as const };

// A session open on a host that went offline looks alive: the screen says it, as the board does.
describe("session screen: the host is offline", () => {
  test("a status line names the host and says the screen shows its last state", () => {
    render(<SessionView title="s" session={session} actions={actions} hostOffline="alfa" />);
    const note = screen.queryByText(/alfa está offline/);
    expect(note).not.toBeNull();
    expect(note?.getAttribute("role")).toBe("status");
  });

  test("with the host online there is no such line", () => {
    render(<SessionView title="s" session={session} actions={actions} />);
    expect(screen.queryByText(/está offline/)).toBeNull();
  });
});
