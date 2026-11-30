import { afterEach, describe, expect, test } from "bun:test";
import type { BoardSyncBoard, BoardSyncLogEntry, BoardSyncStatus } from "@flightdeck/protocol";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, waitFor, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { BoardSyncControl, CardSyncLog } = await import("../../src/features/board/board-sync.tsx");

afterEach(cleanup);

// Issue #5260: the provider's words (the last problem, board and status names, log details) have no
// spaces to break at when they are a URL or a request id. happy-dom has no layout, so the wrap rule is
// read from the classes, as the arena view's test does (#4563).
const t = ptBR.boardSyncUi;
const word = (prefix: string) => `${prefix}-${"x".repeat(200)}`;
const wraps = (el: Element | null | undefined) => el?.className.includes("wrap-anywhere") ?? false;

/** A host that answers the sync commands from a script; nothing leaves the test. */
function stubStore(
  status: BoardSyncStatus,
  boards: BoardSyncBoard[],
  entries: BoardSyncLogEntry[],
) {
  return {
    hostRequest: async (_host: string, type: string) => {
      if (type === "boardsync.status") return { ok: true, data: status };
      if (type === "boardsync.log") return { ok: true, data: { entries } };
      if (type === "boardsync.boards") return { ok: true, data: { boards } };
      return { ok: true, data: {} };
    },
  } as never;
}

async function openDialog(
  status: BoardSyncStatus,
  boards: BoardSyncBoard[] = [],
): Promise<ReturnType<typeof within>> {
  render(<BoardSyncControl store={stubStore(status, boards, [])} hostId="h" projectId="p" />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t.button }));
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeNull());
  return within(screen.getByRole("dialog"));
}

describe("board-sync-long-text: a long word of the provider wraps inside the dialog (#5260)", () => {
  const linked: BoardSyncStatus = {
    linked: true,
    boardId: "PVT_1",
    boardTitle: word("title"),
    columnMap: {},
    statusOptions: [word("status")],
    push: false,
    lastSyncedAt: null,
    pausedUntil: null,
    lastError: word("problem"),
    truncated: false,
  };

  test("the last problem and the linked board's title wrap", async () => {
    const dialog = await openDialog(linked);
    await waitFor(() => expect(dialog.queryByText(/problem-x/)).not.toBeNull());
    const problem = wraps(dialog.getByText(/problem-x/));
    const title = wraps(dialog.getByText(/title-x/));
    expect({ problem, title }).toEqual({ problem: true, title: true });
  });

  test("a status name wraps inside its box and the box does not shrink under the select", async () => {
    const dialog = await openDialog(linked);
    await waitFor(() => expect(dialog.queryByText(/^status-x/)).not.toBeNull());
    const name = dialog.getByText(/^status-x/);
    const found = { wraps: wraps(name), keeps: name.className.includes("shrink-0") };
    expect(found).toEqual({ wraps: true, keeps: true });
  });

  test("a board's title and owner in the list to link wrap", async () => {
    const boards = [{ id: "b1", title: word("board"), owner: word("owner"), number: 1, url: "" }];
    const dialog = await openDialog({ linked: false }, boards);
    await waitFor(() => expect(dialog.queryByText(/board-x/)).not.toBeNull());
    expect(wraps(dialog.getByText(/board-x/))).toBe(true);
  });

  test("a log line's detail wraps inside the card's panel", async () => {
    const entry: BoardSyncLogEntry = {
      at: "2026-10-02T10:00:00Z",
      kind: "push_failed",
      winner: null,
      lostValue: null,
      lostAt: null,
      keptValue: null,
      keptAt: null,
      detail: word("detail"),
    };
    render(<CardSyncLog store={stubStore({ linked: false }, [], [entry])} hostId="h" cardId="c" />);
    await waitFor(() => expect(screen.queryByText(/detail-x/)).not.toBeNull());
    expect(wraps(screen.getByText(/detail-x/))).toBe(true);
  });
});
