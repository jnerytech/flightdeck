import { afterEach, describe, expect, jest, test } from "bun:test";
import type { Arena, ArenaVariant } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { CardArena } = await import("../../src/features/board/card-arena.tsx");

afterEach(() => {
  jest.useRealTimers();
  cleanup();
});

const running: ArenaVariant = {
  id: "v1",
  label: "a",
  model: null,
  effort: null,
  persona: null,
  branch: "fd/x-a",
  worktreePath: "/tmp/x-a",
  queued: false,
  sessionStatus: "running",
  column: "review",
  startedAt: null,
  endedAt: null,
  durationMs: null,
  costUsd: null,
  files: [],
  checks: [],
  notice: null,
};

/** A card with an arena under way; each read of the comparison takes the next answer. */
function open(answers: Array<Arena | null>) {
  const reads: string[] = [];
  const store = {
    hostCommand: async (_host: string, type: string) => {
      reads.push(type);
      return answers.shift() ?? null;
    },
    personas: { ref: () => null },
  };
  render(
    <CardArena
      store={store as never}
      hostId="h1"
      card={
        { id: "c1", arenaVariants: 1, arenaOf: null, worktreePath: null, queued: false } as never
      }
      enabled
      personas={false}
      moment="m1"
      personaName={(id) => id}
    >
      {({ view }) => view}
    </CardArena>,
  );
  return reads;
}
const comparison = () => screen.queryByRole("region", { name: "Comparação da arena" });

describe("CardArena reads the comparison again while a variant works", () => {
  test("a read the host refuses keeps the comparison that was on screen (#4561)", async () => {
    jest.useFakeTimers();
    const reads = open([{ cardId: "c1", variants: [running] }, null]);
    await act(async () => {});
    const first = comparison() !== null;
    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });
    expect({ first, reads: reads.length, kept: comparison() !== null }).toEqual({
      first: true,
      reads: 2,
      kept: true,
    });
  });
});
