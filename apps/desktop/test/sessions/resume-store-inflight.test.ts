import { describe, expect, test } from "bun:test";
import type { InterruptedSession } from "@flightdeck/protocol";
import {
  initialSessionsState,
  type SessionsCore,
  SessionsSlice,
} from "../../src/features/sessions/store.ts";
import { translator } from "../../src/i18n/index.ts";
import { memoryPlatform } from "../fixtures.ts";

/**
 * Issue #4849: a resume also sends the continuation text, so the store leaves out a session that a
 * run is already resuming, whichever dialog (or the auto-resume) asks for it.
 */
const session = (sessionId: string): InterruptedSession => ({
  sessionId,
  name: sessionId,
  cwd: `/work/${sessionId}`,
  persona: null,
  interruptedAt: "2026-11-29T10:00:00.000Z",
  ranMs: 60_000,
  lastRequest: null,
});

/** A slice over a connection whose answers wait until the test lets them go. */
function setup() {
  const requests: string[] = [];
  const release: Array<() => void> = [];
  let state = initialSessionsState();
  const core: SessionsCore = {
    state: () => state,
    update: (patch) => {
      state = { ...state, ...patch };
    },
    storage: memoryPlatform(false, "en").platform.storage,
    connection: () => ({
      request: ((method: string, params: { sessionId: string }) => {
        requests.push(`${method} ${params.sessionId}`);
        return new Promise((resolve) => release.push(() => resolve({})));
      }) as never,
    }),
    t: () => translator("en"),
    success: () => undefined,
  };
  return { slice: new SessionsSlice(core), requests, release };
}

/** Lets every held answer go until the runs are over. */
async function finish(release: Array<() => void>, ...runs: Array<Promise<unknown>>) {
  let over = false;
  const all = Promise.all(runs).then(() => {
    over = true;
  });
  while (!over) {
    for (const go of release.splice(0)) go();
    await Promise.resolve();
  }
  await all;
}

describe("resume-store-inflight: a session is resumed by one run at a time (issue #4849)", () => {
  test("a second run over the same session leaves it out while the first is going", async () => {
    const { slice, requests, release } = setup();
    const first = slice.resumeInterrupted("h1", [session("a")]);
    const second = slice.resumeInterrupted("h1", [session("a")]);
    const [, left] = await Promise.all([finish(release, first, second), second]);
    expect([requests.filter((r) => r === "session.resume a"), left]).toEqual([
      ["session.resume a"],
      {},
    ]);
  });

  test("once the first run ends, the session can be resumed again", async () => {
    const { slice, requests, release } = setup();
    await finish(release, slice.resumeInterrupted("h1", [session("a")]));
    await finish(release, slice.resumeInterrupted("h1", [session("a")]));
    expect(requests.filter((r) => r === "session.resume a")).toHaveLength(2);
  });
});
