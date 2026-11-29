import { describe, expect, test } from "bun:test";
import { interruptedSessions } from "../../../apps/daemon/src/sessions/domain/interrupted.ts";
import { EventStore } from "../../../apps/daemon/src/store/event-store.ts";
import { markInterrupted } from "../../lib/demo/interrupted.ts";

/** One session that finished its turn, as the fake runtime leaves it: idle, with a Claude session id. */
function idleSession(store: EventStore, id: string, name: string, request: string) {
  store.createSession({
    id,
    name,
    cwd: "/projects/flightdeck-web",
    status: "idle",
    permissionMode: "default",
    model: null,
    runtime: "fake",
  });
  store.updateSession(id, { claudeSessionId: `claude-${id}` });
  store.appendEvent(id, { type: "message.user", text: request });
}

describe("demo interrupted: the Resume offer reads what the seed marks (#4863)", () => {
  test("the daemon lists each marked session with its last request, and leaves the others out", () => {
    const store = new EventStore(":memory:");
    idleSession(store, "a", "Checkout work", "Move the checkout to the new gateway.");
    idleSession(store, "b", "Receipts", "Export the receipts as PDF.");
    idleSession(store, "c", "Untouched", "Nothing happened here.");
    markInterrupted(store, ["a", "b"]);
    const offer = interruptedSessions(store, { now: Date.now() });
    expect(offer.map((s) => [s.name, s.lastRequest])).toEqual([
      ["Checkout work", "Move the checkout to the new gateway."],
      ["Receipts", "Export the receipts as PDF."],
    ]);
  });
});
